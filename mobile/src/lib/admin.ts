import { supabase } from '@/lib/supabase';

const adminCache = new Map<string, boolean>();

/**
 * True when the signed-in Auth user is on the app_admins allowlist.
 * Uses the same `link_current_admin_auth_user` RPC the website admin
 * login runs — it returns true only for registered admin Auth users and
 * links the account on first success. Definitive results are cached per
 * Auth user; transient errors are never cached.
 */
export async function checkIsAdmin(userId: string): Promise<boolean> {
  const cached = adminCache.get(userId);
  if (cached !== undefined) return cached;
  try {
    const { data, error } = await supabase.rpc('link_current_admin_auth_user');
    const ok = !error && data === true;
    if (ok) adminCache.set(userId, true);
    return ok;
  } catch {
    return false;
  }
}

export function clearAdminCache(): void {
  adminCache.clear();
}
