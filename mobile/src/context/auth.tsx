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
  /** Email + password sign in. Throws Error(message) on failure. */
  signIn: (email: string, password: string) => Promise<void>;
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
 * Repair the session the probe is about to re-use. Escalating, and deliberately mild at
 * first: re-read it, then refresh it, and only discard it once the server has told us the
 * identity in flight is NOT this member and our own auth server rejects the refresh token.
 */
async function healSession(step: number, foreignIdentity: boolean): Promise<void> {
  try {
    if (step <= 0) {
      await supabase.auth.getSession();
      return;
    }
    const { error } = await supabase.auth.refreshSession();
    if (error && foreignIdentity && refreshTokenRejected(error)) await supabase.auth.signOut();
  } catch {
    /* best effort — the loop retries with whatever state we have */
  }
}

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
  let sawForeignIdentity = false;

  // Widening window. A member whose profile row genuinely does not exist is answered on
  // the SECOND matching no_profile (about 0.3 s), so nothing is delayed for them; a
  // foreign/stale token keeps being retried and healed instead of dead-ending anyone.
  for (const delay of [0, 300, 800, 1600, 2600, 4000]) {
    if (delay) await wait(delay);

    let result: RoleProbe | null = null;
    try {
      const { data, error } = await supabase.rpc('resolve_current_member_role', { p_expected_uid: uid });
      if (error) {
        last = { role: null, unknown: true };
        await healSession(healStep++, sawForeignIdentity);
        continue;
      }
      result = (data ?? null) as RoleProbe | null;
    } catch {
      last = { role: null, unknown: true };
      await healSession(healStep++, sawForeignIdentity);
      continue;
    }

    const status = String(result?.status ?? '');

    if (status === 'member') {
      const role = result?.role;
      if (role === 'admin' || role === 'recruiter' || role === 'seeker') {
        return { role, unknown: false };
      }
      last = { role: null, unknown: true };
      continue;
    }

    // The ONLY status that may end the session in the recovery screen: the server read
    // this exact uid, knows the identity, and found no profile row for it. Demanding it
    // twice keeps a one-off race from ever locking a member out.
    if (status === 'no_profile' && sameUid(result?.auth_user_id, uid)) {
      confirmedMissingProfile += 1;
      if (confirmedMissingProfile >= 2) return { role: null, unknown: false };
      last = { role: null, unknown: true };
      continue;
    }

    // Everything below is not an answer about this member. The token in flight belongs to
    // another identity, so it must never be reported as "you have no profile":
    //   no_profile under a different uid · uid_mismatch · unknown_identity ·
    //   unauthenticated · malformed payload
    sawForeignIdentity =
      sawForeignIdentity || status !== 'member'; // the token in flight is not this member's answer
    last = { role: null, unknown: true };
    await healSession(healStep++, sawForeignIdentity);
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
  // Guards against an older resolveRole() call overwriting a newer one.
  const resolveSeq = useRef(0);

  /**
   * Resolve the role for a session and settle the gate ONLY when the answer is
   * trustworthy. `roleSettled` staying false means "keep showing the splash" —
   * that is what stops a Recruiter/Admin from ever flashing the Job Seeker feed.
   */
  const resolveRole = useCallback(async (next: Session | null): Promise<MemberRole | null> => {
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

    const result = await fetchRole(next);

    if (seq !== resolveSeq.current) return result.role; // superseded

    if (result.role) {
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
        setRole(cached);
        setRoleSettled(true);
        setRoleError(false);
        setRoleUid(next.user.id);
        gateAnswered.current = true;
        return cached;
      }
      setRole(null);
      setRoleSettled(false);
      setRoleError(true);
      setRoleUid(null);
      gateAnswered.current = false;
      return null;
    }

    // Definitive: the server named THIS uid and found no profile row for it.
    setRole(null);
    setRoleSettled(true);
    setRoleError(false);
    setRoleUid(next.user.id);
    gateAnswered.current = true;
    void cacheRole(next.user.id, null);
    return null;
  }, []);

  const refreshRole = useCallback(async (): Promise<MemberRole | null> => {
    setRoleSettled(false);
    return resolveRole(session);
  }, [resolveRole, session]);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        roleFor.current = data.session ?? null;
        // Hold the splash until the role is known, so the very first render
        // after a cold start is already the correct role's home screen.
        await resolveRole(data.session ?? null);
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

      // Re-fetch whenever the member changed OR the gate has no answer yet. Comparing by
      // object identity alone (the old `next !== roleFor.current`) could silently skip
      // the refetch that would have repaired a gate clobbered by a null event.
      const sameMember = roleFor.current?.user.id === next.user.id;
      roleFor.current = next;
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

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(friendlyAuthError(error.message));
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
