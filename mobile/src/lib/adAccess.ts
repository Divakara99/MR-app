/**
 * Ad visibility for the current user — cached, and shared by every screen that
 * renders a banner so one app open costs ONE tier lookup instead of eight.
 *
 * The tier comes from real purchases (reveal.ts → list_app_purchases_for_mobile),
 * so the answer cannot be forged by editing local state. A successful purchase
 * calls invalidateAdsCache() so ads stop on the very next screen.
 */
import { useEffect, useState } from 'react';

import { adsAllowedFor } from '@/lib/adRules';
import { fetchCommerceSettings } from '@/lib/commerce';
import { loadTierInfo } from '@/lib/reveal';
import type { Tier, TierInfo } from '@/lib/reveal';
import type { MemberRole } from '@/context/auth';

/** Re-use the answer for 5 minutes, and only for the same signed-in account. */
const TTL_MS = 5 * 60 * 1000;

let cached: { userId: string; at: number; tier: Tier } | null = null;
let inflight: Promise<TierInfo> | null = null;

export function invalidateAdsCache(): void {
  cached = null;
  inflight = null;
}

async function currentTier(userId: string): Promise<Tier> {
  const now = Date.now();
  if (cached && cached.userId === userId && now - cached.at < TTL_MS) return cached.tier;
  // Collapse parallel mounts (feed + saved + detail on one navigation) into one query.
  inflight = inflight ?? loadTierInfo();
  try {
    const info = await inflight;
    cached = { userId, at: Date.now(), tier: info.tier };
    return info.tier;
  } finally {
    inflight = null;
  }
}

/**
 * True when the current user may be shown a real AdMob ad.
 * Recruiters need no tier query, so their banners appear as soon as the role
 * settles; Job Seekers wait for their plan to resolve (never a flicker).
 */
/**
 * Recruiters short-circuit to "ads on" without a tier lookup, so they would never load the
 * commerce row that carries the live AdMob unit ids. Fetch it for them anyway — once per
 * window, never in parallel — so a unit the admin repointed in the console is used on the
 * very next screen instead of the very next build.
 */
let unitsAt = 0;
let unitsInflight: Promise<unknown> | null = null;

function ensureAdUnitsLoaded(): void {
  if (Date.now() - unitsAt < TTL_MS) return;
  unitsInflight =
    unitsInflight ??
    fetchCommerceSettings()
      .then((settings) => {
        unitsAt = Date.now();
        return settings;
      })
      .catch(() => null)
      .finally(() => {
        unitsInflight = null;
      });
  void unitsInflight;
}

export function useAdsAllowed(role: MemberRole | null, userId: string | null): boolean {
  const [tier, setTier] = useState<Tier | null>(null);

  useEffect(() => {
    setTier(null);
    if (role === 'recruiter') {
      ensureAdUnitsLoaded(); // ads on for recruiters, and they need the live unit ids too
      return;
    }
    if (role !== 'seeker' || !userId) return; // admin: no lookup needed
    let active = true;
    void currentTier(userId)
      .then((t) => {
        if (active) setTier(t);
      })
      .catch(() => {
        // Unreachable server: treat as free (matches loadTierInfo's own fallback)
        // so the monetised path still works offline instead of silently dying.
        if (active) setTier('free');
      });
    return () => {
      active = false;
    };
  }, [role, userId]);

  // One rule for everyone: recruiters short-circuit true inside adsAllowedFor,
  // so they never wait on the (skipped) tier query.
  return adsAllowedFor(role, tier);
}
