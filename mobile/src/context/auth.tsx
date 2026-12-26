import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { checkIsAdmin } from '@/lib/admin';
import { supabase } from '@/lib/supabase';

export type MemberRole = 'seeker' | 'recruiter' | 'admin';

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  /** Role fetched from Supabase (never guessed client-side). Null until loaded. */
  role: MemberRole | null;
  /** True once the first role fetch has completed (even when it found no profile). */
  roleSettled: boolean;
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
async function fetchRole(session: Session | null): Promise<MemberRole | null> {
  if (!session?.user.id) return null;
  try {
    if (await checkIsAdmin(session.user.id)) return 'admin';
  } catch {
    /* fall through to profile lookup */
  }
  try {
    const { data } = await supabase.rpc('list_auth_profiles_for_current_user');
    if (Array.isArray(data) && data.length > 0) {
      const role = (data[0] as { role?: string }).role;
      if (role === 'recruiter') return 'recruiter';
      if (role === 'seeker') return 'seeker';
    }
  } catch {
    /* offline — keep previous role */
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [roleSettled, setRoleSettled] = useState(false);
  const roleFor = useRef<Session | null>(null);

  const refreshRole = useCallback(async (): Promise<MemberRole | null> => {
    const next = await fetchRole(session);
    setRole(next);
    setRoleSettled(true);
    return next;
  }, [session]);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        setLoading(false);
        roleFor.current = data.session ?? null;
        setRole(await fetchRole(data.session ?? null));
        setRoleSettled(true);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(async (_event, next) => {
      if (!mounted) return;
      setSession(next ?? null);
      setLoading(false);
      if (!next) {
        setRole(null);
        setRoleSettled(true);
      }
      // Re-fetch the role from the database on every session change —
      // never route on a stale or guessed role.
      if (next !== roleFor.current) {
        roleFor.current = next ?? null;
        setRole(await fetchRole(next ?? null));
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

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
    await supabase.auth.signOut();
    setRole(null);
    roleFor.current = null;
  };

  return (
    <AuthContext.Provider
      value={{ session, loading, role, roleSettled, refreshRole, signIn, signUp, signOut }}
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
