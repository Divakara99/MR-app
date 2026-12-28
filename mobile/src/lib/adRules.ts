/**
 * WHO SEES ADS — the single decision table behind every ad in the app.
 *
 * Rewarded / interstitial ads were already gated this way inside job/[id].tsx;
 * banners go through these same rules so the four ad formats can never disagree
 * about who is allowed to be shown an ad.
 *
 * | Role        | Plan          | Ads?                                            |
 * |-------------|---------------|-------------------------------------------------|
 * | null        | —             | NO — role not confirmed yet, never flash an ad  |
 * | admin       | anything      | NO — staff review their own listing             |
 * | recruiter   | anything      | YES — posting is free, there is no paid tier    |
 * | seeker      | free          | YES — this is what Starter / Pro removes        |
 * | seeker      | starter / pro | NO — a paying user must not see ads             |
 * | seeker      | unknown yet   | NO — wait for the real answer, do not flicker   |
 *
 * `tier === null` means "still loading". Returning `false` for it means a paid
 * Job Seeker never sees a banner appear-then-disappear; a Free Job Seeker sees
 * it a moment after the profile query resolves.
 */
import type { MemberRole } from '@/context/auth';
import type { Tier } from '@/lib/reveal';

export function adsAllowedFor(role: MemberRole | null, tier: Tier | null): boolean {
  if (!role) return false;
  if (role === 'admin') return false;
  if (role === 'recruiter') return true;
  if (tier === null) return false;
  return tier === 'free';
}
