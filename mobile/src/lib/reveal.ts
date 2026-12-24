import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { fetchCommerceSettings } from '@/lib/commerce';

/** Daily contact-reveal access — same rules as the website. */

export const FREE_DAILY_JOB_LIMIT = 3;
export const FREE_EXTRA_JOB_LIMIT = 7;

export type ExtraRevealField = 'company' | 'manager' | 'phone';
export type ExtraReveals = Partial<Record<ExtraRevealField, boolean>>;

export type DailyAccess = {
  date: string;
  revealed: string[];
  paidRevealed: string[];
  dailyUnlocks: number;
  extraReveals: Record<string, ExtraReveals>;
};

const DAILY_KEY = 'pjs_daily_access';
const APPLIED_KEY = 'pjs_applied_jobs';

export const getTodayKey = () => new Date().toLocaleDateString('en-CA');

export const emptyDailyAccess = (): DailyAccess => ({
  date: getTodayKey(),
  revealed: [],
  paidRevealed: [],
  dailyUnlocks: 0,
  extraReveals: {},
});

export async function loadDailyAccess(): Promise<DailyAccess> {
  try {
    const raw = await AsyncStorage.getItem(DAILY_KEY);
    if (!raw) return emptyDailyAccess();
    const parsed = JSON.parse(raw) as Partial<DailyAccess>;
    if (parsed.date !== getTodayKey()) return emptyDailyAccess(); // new day = reset
    return {
      date: getTodayKey(),
      revealed: Array.isArray(parsed.revealed) ? parsed.revealed : [],
      paidRevealed: Array.isArray(parsed.paidRevealed) ? parsed.paidRevealed : [],
      dailyUnlocks: Number.isFinite(parsed.dailyUnlocks)
        ? Math.max(0, Math.floor(parsed.dailyUnlocks as number))
        : 0,
      extraReveals:
        parsed.extraReveals && typeof parsed.extraReveals === 'object' ? parsed.extraReveals : {},
    };
  } catch {
    return emptyDailyAccess();
  }
}

export async function saveDailyAccess(access: DailyAccess): Promise<void> {
  try {
    await AsyncStorage.setItem(DAILY_KEY, JSON.stringify({ ...access, date: getTodayKey() }));
  } catch {
    /* ignore */
  }
  // Best-effort server sync when the seeker profile is linked.
  try {
    const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
    const seeker = Array.isArray(profiles)
      ? (profiles as { role: string; mobile: string }[]).find((p) => p.role === 'seeker')
      : null;
    if (seeker?.mobile) {
      await supabase.rpc('set_app_user_state', {
        p_role: 'seeker',
        p_mobile: seeker.mobile,
        p_payload: { dailyAccess: access },
      });
    }
  } catch {
    /* local save already succeeded */
  }
}

/** Applied-jobs set (persisted). */
export async function loadApplied(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(APPLIED_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function saveApplied(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(APPLIED_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export type Tier = 'free' | 'starter' | 'pro';

export type TierInfo = {
  tier: Tier;
  limit: number;
  activeUntil: string | null;
};

/** Current paid tier from real purchases (falls back to Free). */
export async function loadTierInfo(): Promise<TierInfo> {
  const free: TierInfo = { tier: 'free', limit: FREE_DAILY_JOB_LIMIT, activeUntil: null };
  try {
    const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
    const seeker = Array.isArray(profiles)
      ? (profiles as { role: string; mobile: string }[]).find((p) => p.role === 'seeker')
      : null;
    if (!seeker?.mobile) return free;
    const { data: purchases } = await supabase.rpc('list_app_purchases_for_mobile', {
      p_mobile: seeker.mobile,
    });
    if (!Array.isArray(purchases)) return free;
    const now = Date.now();
    const active = (purchases as { plan: string; status: string; expires_at: string }[])
      .filter((p) => p.status === 'paid' && new Date(p.expires_at).getTime() > now)
      .sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime());
    const best = active.pop();
    if (!best || (best.plan !== 'starter' && best.plan !== 'pro')) return free;
    const commerce = await fetchCommerceSettings();
    const cfg = commerce.plans[best.plan];
    const limit = cfg.unlimited ? 9999 : Math.max(1, cfg.dailyLimit || 15);
    return { tier: best.plan, limit, activeUntil: best.expires_at };
  } catch {
    return free;
  }
}

/** Free access kind by position in the feed — mirrors the website. */
export function getJobAccessKind(
  index: number,
  tier: Tier,
  isAdmin: boolean,
  freeDailyLimitComplete: boolean,
): 'standard' | 'extra' | 'hidden' {
  if (isAdmin || tier !== 'free') return 'standard';
  if (index >= 0 && index < FREE_DAILY_JOB_LIMIT) return 'standard';
  if (index >= FREE_DAILY_JOB_LIMIT && index < FREE_DAILY_JOB_LIMIT + FREE_EXTRA_JOB_LIMIT) {
    return freeDailyLimitComplete ? 'extra' : 'hidden';
  }
  return 'hidden';
}
