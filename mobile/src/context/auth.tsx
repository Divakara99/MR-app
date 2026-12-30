import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { checkIsAdmin } from '@/lib/admin';
import { clearAllMemberCache } from '@/lib/memberCache';
import { supabase } from '@/lib/supabase';

/** Last confirmed role, used only as an offline fallback for the SAME user id. */
const ROLE_CACHE_KEY = 'pjs_role_cache_v1';

export type MemberRole = 'seeker' | 'recruiter' | 'admin';

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  /** Role fetched from Supabase (never guessed client-side). Null until loaded. */
  role: MemberRole | null;
  /** True once the first role fetch has completed (even when it found no profile). */
  roleSettled: boolean;
  /** True when the role could NOT be confirmed (server unreachable, nothing cached).
   *  Screens offer Retry instead of spinning forever or guessing a dashboard. */
  roleError: boolean;
  /** The auth uid that `role`/`roleSettled` describe. A screen must refuse a settled
   *  "no profile" answer that belongs to a DIFFERENT uid than the session in hand —
   *  that mix-up is how a valid account got locked onto the recovery screen. */
  roleUid: string | null;
  /** Re-fetches the role from the database (after sign-in / profile changes). */
  refreshRole: () => Promise<MemberRole | null>;
  /** Email + password sign in AND the role check in one action. Throws Error(message)
   *  with a human reason when either fails — the sign-in form stays visible, so there is
   *  no waiting gate anywhere after this call (owner directive, 31 Dec). */
  signIn: (email: string, password: string) => Promise<MemberRole>;
  /** Returns 'pending' when email confirmation is required first. */
  signUp: (email: string, password: string) => Promise<'confirmed' | 'pending'>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/** Human-friendly auth error messages (shown via Alert + inline). */
const friendlyAuthError = (message: string): string => {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Incorrect email or password. Try again.';
  if (lower.includes('email not confirmed')) return 'Please confirm your email first, then sign in.';
  if (lower.includes('password should be at least')) return 'Password must be at least 6 characters.';
  if (lower.includes('already registered') || lower.includes('already been registered')) {
    return 'This email already has an account. Switch to Sign In (use Forgot password if needed). If you deleted this account earlier, wait 1 minute and try again.';
  }
  if (lower.includes('sign ups are not allowed') || lower.includes('provider is not allowed')) {
    return 'Email sign-up is disabled on the server. Please contact support.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('fetch') || lower.includes('network')) {
    return 'Network error. Check your connection and try again.';
  }
  return message || 'Something went wrong. Please try again.';
};

/**
 * The signed-in member's role, ALWAYS read from Supabase:
 *  - admin  → the allowlisted app_admins account (checkIsAdmin RPC)
 *  - recruiter / seeker → role on the auth-linked profile row
 * Session restore (onAuthStateChange) re-fetches it, so a recruiter or admin
 * is never routed into the Job Seeker dashboard after reopening the app.
 */
type RoleResult = {
  role: MemberRole | null;
  /** True when the server could NOT give a definitive answer (offline, or the
   *  access token had not reached it yet). The UI must keep waiting / offer
   *  Retry — it must never claim the account has no role. */
  unknown: boolean;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Ask the server who this member is.
 *
 * `resolve_current_member_role()` answers with an explicit status so an empty
 * result can never be mistaken for "this account has no role":
 *   member          → definitive role (admin allowlist, or the profile row;
 *                     the RPC also self-heals an unlinked profile row by
 *                     matching this Auth user's email / mobile)
 *   no_profile      → definitive "authenticated as THIS uid, no profile row exists"
 *   uid_mismatch    → the token in flight belongs to another member → heal the session,
 *                     never an answer about the member being asked about
 *   unknown_identity→ the token's sub is not an auth user in this project (a session
 *                     restored from a build pointed at another backend) → heal, retry
 *   unauthenticated → the request carried no usable identity (token still
 *                     refreshing) → retry, never a dead end
 */
type RoleProbe = {
  status?: string;
  role?: string;
  /** The uid the server actually read out of the JWT. */
  auth_user_id?: string;
  expected_user_id?: string;
};

const sameUid = (left?: string, right?: string): boolean =>
  String(left ?? '').toLowerCase() === String(right ?? '').toLowerCase();

/**
 * Was this refresh rejected by OUR auth server, as opposed to the network being down?
 * Only a genuine rejection justifies clearing the stored session: an offline phone must
 * never be logged out because a retryable fetch failure looked like a bad token.
 */
function refreshTokenRejected(error: unknown): boolean {
  const err = error as { name?: string; status?: number } | null;
  if (!err) return false;
  const name = String(err.name ?? '');
  if (name === 'AuthRetryableFetchError' || name === 'AuthUnknownError') return false;
  const status = Number(err.status ?? 0);
  return (
    name === 'AuthSessionMissingError' ||
    name === 'AuthInvalidTokenResponseError' ||
    name === 'AuthInvalidCredentialsError' ||
    status === 400 ||
    status === 401
  );
}

/**
 * When healSession refreshed the token, in milliseconds since the epoch. supabase-js emits
 * TOKEN_REFRESHED (and on RN sometimes SIGNED_IN) carrying a NEW Session object, so an auth
 * event is expected to arrive right after we heal. The listener uses this timestamp to avoid
 * treating our own repair as a reason to start a fresh role probe.
 */
let authHealAt = 0;

/** True while a heal is awaiting the auth client, so its events are recognisable. */
let authHealInProgress = false;

/** A TOKEN_REFRESHED arriving within this window was produced by our own heal. */
const HEAL_EVENT_WINDOW_MS = 1500;

const isSelfHealEvent = (): boolean =>
  authHealInProgress || (authHealAt > 0 && Date.now() - authHealAt < HEAL_EVENT_WINDOW_MS);

/**
 * WHY the last role check failed, as one short human string. Field reports of the stuck
 * gate were unfixable across three releases because the screen said only "still checking":
 * offline, dead token, and a stale PostgREST schema cache (the actual 30 Dec cause) look
 * identical from the outside, and the audit log is disabled server-side. One API error code
 * turns the next screenshot into a five-second diagnosis.
 */
let lastProbeFailure = '';
export const getRoleProbeReport = (): string => lastProbeFailure;
const markProbeFailure = (cause: string): void => {
  lastProbeFailure = cause.slice(0, 140);
};

/**
 * Repair the session the probe is about to re-use. Escalating, and deliberately mild at
 * first: re-read it, then refresh it, and discard the stored session as soon as our own
 * auth server rejects the refresh token — a rejected token is worthless for ANY member,
 * and 1.2.9 only cleared it for foreign identities, which left the owner of a dead token
 * on a Retry screen that could never succeed.
 *
 * `allowRefresh` exists because refreshSession() is not side-effect-free: it emits auth
 * events. Without the guards in the provider, heal → TOKEN_REFRESHED → new probe → heal
 * became a loop that kept roleSettled false forever, and the only screen without a button
 * ("Checking your account…") was stuck on screen. That is what 1027 can do in the field.
 */
async function healSession(
  step: number,
  foreignIdentity: boolean,
  allowRefresh: boolean,
): Promise<void> {
  try {
    if (step <= 0) {
      await supabase.auth.getSession();
      return;
    }
    if (!allowRefresh) return; // token churn is not making progress; stop poking the auth client
    authHealInProgress = true;
    authHealAt = Date.now();
    const { error } = await supabase.auth.refreshSession();
    // scope 'local' clears AsyncStorage and fires SIGNED_OUT without needing the network —
    // the member lands on a clean sign-in form instead of a Retry that can only ever fail.
    void foreignIdentity; // still escalated by the ladder below; no longer a precondition
    if (error && refreshTokenRejected(error)) await supabase.auth.signOut({ scope: 'local' });
  } catch {
    /* best effort — the loop retries with whatever state we have */
  } finally {
    authHealInProgress = false;
  }
}

/**
 * Wall-clock ceiling for one role probe. The retry ladder below can burn ~9.3 s of waiting;
 * a phone on a bad connection can stretch that further, and while it runs the gate is
 * unsettled — which is the spinner screen. Past the budget we stop and report "unknown", so
 * the member gets a screen with a Retry button instead of an endless wait.
 */
const PROBE_BUDGET_MS = 11000;

/** At most one token refresh per probe; more churn has not been shown to help. */
const MAX_HEAL_REFRESHES = 1;

async function fetchRole(session: Session | null): Promise<RoleResult> {
  const uid = session?.user.id;
  // No session is NOT an answer about anybody. Reporting it as definitive is what
  // produced the "no member record is attached to this sign-in" screen for accounts
  // that exist and are linked (proved live: resolve_current_member_role answers
  // member/seeker for the very uid that dead-ended). `unknown` keeps it recoverable.
  if (!uid) return { role: null, unknown: true };

  let last: RoleResult = { role: null, unknown: true };
  let confirmedMissingProfile = 0;
  let healStep = 0;
  let refreshesUsed = 0;
  let sawForeignIdentity = false;
  const startedAt = Date.now();

  // Widening window. A member whose profile row genuinely does not exist is answered on
  // the SECOND matching no_profile (about 0.3 s), so nothing is delayed for them; a
  // foreign/stale token keeps being retried and healed instead of dead-ending anyone.
  for (const delay of [0, 300, 800, 1600, 2600, 4000]) {
    if (Date.now() - startedAt > PROBE_BUDGET_MS) {
      // Budget spent. Report "unknown" so the caller shows Retry, never a bare spinner —
      // and say so on the screen, over whatever the last attempt's reason was.
      markProbeFailure(`check timed out after ${Math.round((Date.now() - startedAt) / 1000)}s (${lastProbeFailure || 'no answer from the server'})`);
      return { role: null, unknown: true };
    }
    if (delay) await wait(delay);

    let result: RoleProbe | null = null;
    try {
      const { data, error } = await supabase.rpc('resolve_current_member_role', { p_expected_uid: uid });
      if (error) {
        last = { role: null, unknown: true };
        // PGRST202 here means the API gateway does not know the function signature — an
        // ops problem no build can fix; the reload fix for it shipped on 30 Dec.
        markProbeFailure(`server: ${String((error as { code?: string }).code ?? 'rpc-error')} ${String(error.message ?? '').slice(0, 84)}`);
        const mayRefresh = refreshesUsed < MAX_HEAL_REFRESHES;
        if (mayRefresh) refreshesUsed += 1;
        await healSession(healStep++, sawForeignIdentity, mayRefresh);
        continue;
      }
      result = (data ?? null) as RoleProbe | null;
    } catch (e) {
      last = { role: null, unknown: true };
      markProbeFailure(`network: ${String((e as { message?: string })?.message ?? e).slice(0, 84)}`);
      const mayRefresh = refreshesUsed < MAX_HEAL_REFRESHES;
      if (mayRefresh) refreshesUsed += 1;
      await healSession(healStep++, sawForeignIdentity, mayRefresh);
      continue;
    }

    const status = String(result?.status ?? '');

    if (status === 'member') {
      const role = result?.role;
      if (role === 'admin' || role === 'recruiter' || role === 'seeker') {
        return { role, unknown: false };
      }
      last = { role: null, unknown: true };
      markProbeFailure(`server: member role unreadable (${String(role ?? 'missing').slice(0, 40)})`);
      continue;
    }

    // The ONLY status that may end the session in the recovery screen: the server read
    // this exact uid, knows the identity, and found no profile row for it. Demanding it
    // twice keeps a one-off race from ever locking a member out.
    if (status === 'no_profile' && sameUid(result?.auth_user_id, uid)) {
      confirmedMissingProfile += 1;
      if (confirmedMissingProfile >= 2) return { role: null, unknown: false };
      last = { role: null, unknown: true };
      markProbeFailure(`server: no profile row for this id yet (look ${confirmedMissingProfile} of 2)`);
      continue;
    }

    // Everything below is not an answer about this member. The token in flight belongs to
    // another identity, so it must never be reported as "you have no profile":
    //   no_profile under a different uid · uid_mismatch · unknown_identity ·
    //   unauthenticated · malformed payload
    markProbeFailure(status ? `server said: ${status.slice(0, 60)}` : 'server: malformed answer');
    sawForeignIdentity =
      sawForeignIdentity || status !== 'member'; // the token in flight is not this member's answer
    last = { role: null, unknown: true };
    const mayRefresh = refreshesUsed < MAX_HEAL_REFRESHES;
    if (mayRefresh) refreshesUsed += 1;
    await healSession(healStep++, sawForeignIdentity, mayRefresh);
  }

  return last;
}

const cacheRole = async (userId: string, role: MemberRole | null): Promise<void> => {
  try {
    await AsyncStorage.setItem(ROLE_CACHE_KEY, JSON.stringify({ userId, role }));
  } catch {
    /* cache is best-effort only */
  }
};

const readCachedRole = async (userId: string): Promise<MemberRole | null> => {
  try {
    const raw = await AsyncStorage.getItem(ROLE_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { userId?: string; role?: MemberRole | null };
    // Never trust the cache across a different account.
    return cached.userId === userId && (cached.role === 'admin' || cached.role === 'recruiter' || cached.role === 'seeker')
      ? cached.role
      : null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [roleSettled, setRoleSettled] = useState(false);
  const [roleError, setRoleError] = useState(false);
  const [roleUid, setRoleUid] = useState<string | null>(null);
  const roleFor = useRef<Session | null>(null);
  // Does the gate currently hold an answer for the session in hand? Tracked in a ref
  // (not state) so the auth listener can read the value it had at event time.
  const gateAnswered = useRef(false);
  // The member whose role probe is RUNNING right now. Without this, every token refresh
  // (which healSession itself triggers) delivered a new Session object, restarted the probe
  // and superseded the in-flight one — so roleSettled never turned true and members sat on
  // "Checking your account…" with no button. 1027 in the field, screenshots at 8:27/8:28.
  const probeUid = useRef<string | null>(null);
  // The role currently APPLIED to the UI (cache or server). Unverifiable-ROLE only drops the
  // session when NOTHING has ever been applied for this member — an in-app refresh failing
  // while the member already sits in their dashboard must never log them out.
  const appliedRole = useRef<MemberRole | null>(null);
  // Guards against an older resolveRole() call overwriting a newer one.
  const resolveSeq = useRef(0);

  /**
   * Resolve the role for a session and settle the gate ONLY when the answer is
   * trustworthy. `roleSettled` staying false means "keep showing the splash" —
   * that is what stops a Recruiter/Admin from ever flashing the Job Seeker feed.
   */
  const resolveRole = useCallback(async (next: Session | null): Promise<MemberRole | null> => {
    // One probe per member — enforced HERE, not only in the listener. Proven in production
    // on 30 Dec: cold start ran bootstrap's getSession() AND the auth-event path, and the
    // database logged two identical role RPCs 78 microseconds apart. Two in-flight probes
    // supersede each other through resolveSeq, so both correct answers can be thrown away —
    // the member waits on the spinner for an answer that already arrived, and Retry works
    // because it is the only caller that ever runs exactly one probe. This check MUST stay
    // above the seq bump: superseding the live probe and then returning without replacing
    // it is precisely how the gate strands. refreshRole (Retry) clears probeUid first,
    // so a deliberate retry can never be blocked by this guard.
    if (next?.user.id && probeUid.current === next.user.id) return null;
    const seq = (resolveSeq.current += 1);
    setRoleError(false);

    if (!next?.user.id) {
      // Nothing was asked, so nothing is settled. The role gate only renders while a
      // session exists; settling to null here is precisely how a real member ended up on
      // the "no member record" dead-end while a session was in hand.
      setRole(null);
      setRoleSettled(false);
      setRoleUid(null);
      gateAnswered.current = false;
      return null;
    }

    // An access token that is ALREADY past expiry can never resolve anything: the API
    // rejects every call, so the probe burns its budget for nothing and Retry repeats the
    // same failure (the server proved it on 30 Dec: mglover's session had never refreshed
    // once since sign-in, 11 hours before the screenshot). Refresh first, absorb the event
    // it emits, and probe with the token that comes back.
    probeUid.current = next.user.id; // claim before any await so a parallel caller dedupes
    const expiresAt = Number(next.expires_at ?? 0);
    let working: Session | null = next;
    if (expiresAt > 0 && expiresAt * 1000 <= Date.now() + 30000) {
      markProbeFailure('saved login token expired — refreshing it before checking');
      try {
        authHealInProgress = true;
        authHealAt = Date.now();
        const { data, error } = await supabase.auth.refreshSession();
        authHealInProgress = false;
        authHealAt = Date.now();
        if (seq !== resolveSeq.current) {
          if (probeUid.current === next.user.id) probeUid.current = null;
          return null; // a sign-in happened while we waited
        }
        if (error && refreshTokenRejected(error)) {
          if (probeUid.current === next.user.id) probeUid.current = null;
          await supabase.auth.signOut({ scope: 'local' });
          markProbeFailure('saved login is no longer valid — sign in again');
          return null; // the listener routes to the sign-in form
        }
        if (data?.session) working = data.session;
      } catch (e) {
        authHealInProgress = false;
        markProbeFailure(`expired-token refresh failed: ${String((e as { message?: string })?.message ?? e).slice(0, 70)}`);
      }
    }

    let result: RoleResult;
    try {
      result = await fetchRole(working);
    } finally {
      if (probeUid.current === next.user.id) probeUid.current = null;
    }

    if (seq !== resolveSeq.current) return result.role; // superseded

    if (result.role) {
      appliedRole.current = result.role;
      setRole(result.role);
      setRoleSettled(true);
      setRoleUid(next.user.id);
      gateAnswered.current = true;
      void cacheRole(next.user.id, result.role);
      return result.role;
    }

    // No role from the server.
    if (result.unknown) {
      // Server unreachable / identity not established yet. Fall back to the
      // cached role for this exact user, otherwise surface Retry — never a
      // guessed dashboard and never a permanent spinner.
      const cached = await readCachedRole(next.user.id);
      if (seq !== resolveSeq.current) return cached;
      if (cached) {
        appliedRole.current = cached;
        setRole(cached);
        setRoleSettled(true);
        setRoleError(false);
        setRoleUid(next.user.id);
        gateAnswered.current = true;
        return cached;
      }
      // GATE REMOVED: no answer, no cache — do NOT park anyone on a spinner or a Retry
      // screen. Clear the (unverifiable) session locally; the member lands on the sign-in
      // form where the reason is visible and credentials work again. The server-side
      // session stays untouched (scope local), nothing about the account changes.
      setRole(null);
      setRoleSettled(false);
      setRoleError(true);
      setRoleUid(null);
      gateAnswered.current = false;
      if (appliedRole.current === null) {
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {
          /* storage was already unreachable */
        }
        setSession(null);
        roleFor.current = null;
      }
      return null;
    }

    // Definitive: the server named THIS uid and found no profile row for it. Same rule as
    // above — no dead-end screen exists any more; this login goes back to the form.
    setRole(null);
    setRoleSettled(false); // NOT settled with null: that state WAS the dead-end screen
    setRoleError(false);
    setRoleUid(null);
    gateAnswered.current = false;
    appliedRole.current = null;
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* best effort */
    }
    setSession(null);
    roleFor.current = null;
    return null;
  }, []);

  /**
   * Background truth-check after a cache-first open. Silent while the server agrees (the
   * normal case); repoints the dashboard if the role genuinely changed; drops a login whose
   * profile row has since been deleted. Never shows a blocking screen, never logs out on a
   * mere network miss (the cache stays applied — offline-safe by design).
   */
  const reconcile = async (next: Session, applied: MemberRole): Promise<void> => {
    const r = await fetchRole(next);
    if (r.role) {
      if (r.role !== applied) {
        appliedRole.current = r.role;
        setRole(r.role);
        setRoleSettled(true);
        setRoleUid(next.user.id);
        gateAnswered.current = true;
        void cacheRole(next.user.id, r.role);
      }
      return;
    }
    if (!r.unknown) {
      // The server knows this uid and says the profile is GONE. Do not keep a member inside
      // a dashboard that no longer exists; the form explains itself, so no dead screen.
      appliedRole.current = null;
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        /* best effort */
      }
      return;
    }
    // unknown + cache applied: keep the cache. There is no spinner on this path.
  };

  const refreshRole = useCallback(async (): Promise<MemberRole | null> => {
    // Retry from a screen must actually retry, even if a probe for this member is still
    // running (it may be the one that is stuck).
    probeUid.current = null;
    setRoleSettled(false);
    return resolveRole(session);
  }, [resolveRole, session]);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        const s = data.session ?? null;
        setSession(s);
        roleFor.current = s;
        if (s) {
          // CACHE-FIRST (the gate replacement): every sign-in resolves and caches the role
          // BEFORE entering the app, so a restored session ALWAYS has an answer — open the
          // right dashboard instantly, then let reconcile() verify with the server in the
          // background. Strict routing holds: the cached role is this uid's last confirmed one.
          const cached = await readCachedRole(s.user.id);
          if (cached) {
            appliedRole.current = cached;
            setRole(cached);
            setRoleSettled(true);
            setRoleError(false);
            setRoleUid(s.user.id);
            gateAnswered.current = true;
            if (mounted) setLoading(false);
            void reconcile(s, cached);
            return;
          }
          // Rare: session without a cache (killed during a very first sign-in). One bounded
          // probe; on failure resolveRole drops the session back to the form — no spinner.
          await resolveRole(s);
        }
        if (mounted) setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
        // A failed session read is "unknown", never a settled no-role: settled+null is
        // the exact state the dead-end screen renders on.
        if (mounted) setRoleError(true);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(async (event, next) => {
      if (!mounted) return;
      const name = String(event ?? '');

      if (!next) {
        // ⚠️ THE DEAD-END'S ACTUAL CAUSE. supabase-js emits events carrying a null
        // session around initialisation — INITIAL_SESSION before AsyncStorage has been
        // read, and on React Native sometimes a null SIGNED_OUT that the client itself
        // cancels a moment later with the real session. Treating that placeholder as a
        // logout used to do three things at once: bump resolveSeq (discarding the
        // in-flight, correct role lookup), null the role, and settle the gate with no
        // error — which is precisely the state the "no member record is attached to this
        // sign-in" screen renders on. The members then saw a permanent dead-end for an
        // account the database answers happily (verified: member/seeker for uid
        // 787a4ab9…, member/recruiter for uid 24370c19…), and Retry "magically" worked.
        if (name === 'INITIAL_SESSION') {
          setLoading(false);
          return; // wait for the authoritative getSession() above
        }
        if (roleFor.current) {
          // A null event that contradicts a session we already resolved for: ask the
          // auth client who it actually has instead of trusting the event.
          const { data } = await supabase.auth.getSession();
          if (mounted && data.session) {
            setSession(data.session);
            roleFor.current = data.session;
            setLoading(false);
            if (!gateAnswered.current) await resolveRole(data.session);
            return;
          }
        }
        setSession(null);
        setLoading(false);
        resolveSeq.current += 1;
        setRole(null);
        setRoleSettled(false); // not settled: there is no session to answer about
        setRoleError(false);
        setRoleUid(null);
        gateAnswered.current = false;
        roleFor.current = null;
        void AsyncStorage.removeItem(ROLE_CACHE_KEY).catch(() => undefined);
        return;
      }

      setSession(next);
      setLoading(false);

      const sameMember = roleFor.current?.user.id === next.user.id;
      roleFor.current = next;

      // A new Session object from OUR OWN token heal is not a new sign-in. Restarting the
      // probe here is what made it loop: probe → heal → TOKEN_REFRESHED → probe → …
      if (sameMember && isSelfHealEvent()) return;

      // One probe per member at a time. Let the running one finish; restarting it would
      // discard the answer it is about to deliver.
      if (sameMember && probeUid.current === next.user.id) return;

      // Re-fetch whenever the member changed OR the gate has no answer yet. Comparing by
      // object identity alone (the old `next !== roleFor.current`) could silently skip
      // the refetch that would have repaired a gate clobbered by a null event.
      if (!sameMember || !gateAnswered.current) {
        setRoleSettled(false);
        await resolveRole(next);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [resolveRole]);

  const signIn = async (email: string, password: string): Promise<MemberRole> => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(friendlyAuthError(error.message));

    // The role check is now PART of signing in — same single, clean probe Retry always
    // succeeded with, but automatic. The form shows its busy state while this runs; the
    // member either lands in the correct dashboard or gets a clear message on the form.
    const { data } = await supabase.auth.getSession();
    const s = data.session;
    const r = await fetchRole(s);
    if (s && r.role) {
      resolveSeq.current += 1; // retire any boot-era probe so it cannot overwrite this
      appliedRole.current = r.role;
      probeUid.current = null;
      setSession(s);
      roleFor.current = s;
      setRole(r.role);
      setRoleSettled(true);
      setRoleError(false);
      setRoleUid(s.user.id);
      gateAnswered.current = true;
      void cacheRole(s.user.id, r.role);
      return r.role;
    }
    const why = getRoleProbeReport();
    try {
      await supabase.auth.signOut({ scope: 'local' }); // server session kept; local state dropped
    } catch {
      /* best effort */
    }
    resolveSeq.current += 1;
    appliedRole.current = null;
    probeUid.current = null;
    setSession(null);
    roleFor.current = null;
    setRole(null);
    setRoleSettled(false);
    setRoleError(false);
    setRoleUid(null);
    gateAnswered.current = false;
    throw new Error(
      r.unknown
        ? `Could not confirm your role${why ? ` (${why})` : ''} — check your connection and sign in again.`
        : 'This login has no member record yet — use Create Account, or contact support.',
    );
  };

  const signUp = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(friendlyAuthError(error.message));
    return data.session ? ('confirmed' as const) : ('pending' as const);
  };

  const signOut = async () => {
    const leaving = session?.user.id ?? roleFor.current?.user.id;
    await supabase.auth.signOut();
    resolveSeq.current += 1;
    appliedRole.current = null;
    // Settled=true here is the same trap that locked members onto the dead-end: it is a
    // definitive "this login has no profile" answer, and there is no login to answer about.
    // The next sign-in re-resolves from scratch either way.
    setRole(null);
    setRoleSettled(false);
    setRoleError(false);
    setRoleUid(null);
    gateAnswered.current = false;
    roleFor.current = null;
    // Never leave the next member on this device with someone else's cached
    // role, profile or dashboard numbers.
    void AsyncStorage.removeItem(ROLE_CACHE_KEY).catch(() => undefined);
    void clearAllMemberCache(leaving).catch(() => undefined);
  };

  return (
    <AuthContext.Provider
      value={{ session, loading, role, roleSettled, roleError, roleUid, refreshRole, signIn, signUp, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
