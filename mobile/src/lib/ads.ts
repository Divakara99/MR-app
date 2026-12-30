import { Platform } from 'react-native';

import { getAdUnit, hydrateAdUnits } from '@/lib/adUnits';

/**
 * REAL AdMob ads — no sponsored placeholders, no fake videos.
 * Unlock grants ONLY after a real rewarded ad is earned (AdMob policy
 * compliant reward). Apply plays a real interstitial when one is ready.
 *
 * Native Android: real Google ads from the live ad units.
 * Web preview: the module is native-only, so calls resolve 'unavailable'
 * / 'failed' — the UI tells the truth instead of faking a video.
 *
 * The console filter matters as much as the id: a unit listed under
 * "Ad unit serving type → Partner bidding" is an ad-exchange object and your own
 * SDK must not request it — Google rejects the call with error-code-invalid-request.
 * Only units under "Standard" are requestable.
 *
 * The ids are FALLBACKS. <BannerAd />, showRewardedAd() and showInterstitialAd() ask
 * src/lib/adUnits.ts, which takes the live value from app_settings → commerce →
 * payment.admob, so a new ad unit can be adopted with no build and no Play review.
 */

void hydrateAdUnits();

/**
 * Anchor / in-content banner, rendered by <BannerAd /> (src/components).
 * Who may see it is decided by src/lib/adRules.ts — Admins and Job Seekers on a
 * live Starter/Pro plan never do.
 */
/** @deprecated compiled fallback only — request the live id with getAdUnit('banner'). */
export const BANNER_UNIT = 'ca-app-pub-3694622521401615/4502467616';

/**
 * The last banner request made on this device. AdMob failures used to be dropped on
 * the floor (onAdFailedToLoad={() => setStatus('dead')}), so "the banner is not
 * showing" could never be answered: no-fill during approval, a unit that belongs to a
 * different AdMob app, and a build without the native module all looked identical.
 */
export type BannerAttempt = {
  at: number;
  unitId: string;
  ok: boolean;
  code: string;
  message: string;
};

let lastBannerAttempt: BannerAttempt | null = null;

export function recordBannerAttempt(attempt: BannerAttempt): void {
  lastBannerAttempt = attempt;
}

export function getLastBannerAttempt(): BannerAttempt | null {
  return lastBannerAttempt;
}

// react-native-google-mobile-ads reports failures as `googleMobileAds/error-code-*`
// (see ReactNativeGoogleMobileAdsCommon.java in that package), while the raw Android
// SDK uses numeric AdView codes. Both shapes are mapped here, otherwise the Admin
// self-test prints a duplicated blob instead of something actionable.
const AD_CODE_HELP: Record<string, string> = {
  '0': 'Internal AdMob error — common while a new app or ad unit is still being approved.',
  '1': 'Invalid ad size requested.',
  '2': 'The ad request was rejected — almost always because the ad unit ID does not belong to the AdMob app compiled into this build, or the unit is archived/inactive in AdMob.',
  '3': 'No fill — AdMob had no ad to serve. Normal for a brand-new app/unit until Ads approval finishes.',
  '4': 'Network error on the device.',
  '5': 'Invalid ad unit ID — this unit does not belong to the AdMob app in the build.',
  '6': 'Banner too small for this screen width.',
  '7': 'Internal error, ad cache unavailable.',
  '8': 'Ad size not supported on this device.',
  'internal-error': 'Internal AdMob error — common while a new app or ad unit is still being approved.',
  'invalid-request': 'The ad request was rejected — almost always because the ad unit ID does not belong to the AdMob app compiled into this build, or the unit is archived/inactive in AdMob.',
  'network-error': 'Network error on the device — check the phone has internet.',
  'no-fill': 'No fill — AdMob had no ad to serve. Normal for a brand-new app/unit until Ads approval finishes.',
  'mediation-no-fill': 'No ad from the mediation waterfall.',
  'app-id-missing': 'The AdMob app ID is missing from this build (AndroidManifest meta-data).',
  'invalid-ad-string': 'An ad unit ID or app ID in the request is malformed.',
  'request-id-mismatch': 'Google dropped this request internally — usually transient, just retry.',
  'invalid-ad-unit-id': 'The ad unit ID is not valid for the AdMob app in this build.',
  'unknown': 'AdMob reported an unknown error.',
};

/** `googleMobileAds/error-code-invalid-request` → `INVALID REQUEST` for a status row. */
export function adCodeLabel(code: string): string {
  const key = String(code ?? '')
    .replace(/^googleMobileAds\//, '')
    .replace(/^error-code-/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return key ? key.toUpperCase() : 'unknown';
}

/** Plain-English meaning of an AdMob failure, without repeating the code. */
export function explainAdError(code: string, message = ''): string {
  const raw = String(code ?? '').trim();
  const key = raw.replace(/^googleMobileAds\//, '').replace(/^error-code-/, '');
  const help = AD_CODE_HELP[key] ?? AD_CODE_HELP[raw];
  // Google embeds the code inside the message too: strip it so it is not shown twice.
  const clean = String(message ?? '')
    .replace(/\[?googleMobileAds\/error-code-[a-z-]+\]?/g, '')
    // The SDK prefixes its own message with "AdMob error <code>:", which the line above
    // empties out — drop the orphaned prefix too, or the readout ends up reading
    // "Google: AdMob error : The ad request was successful…".
    .replace(/^\s*admob\s+error\s*[:\-–]?\s*/i, '')
    .replace(/^\s*[:\-–]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (help) return clean && !help.toLowerCase().includes(clean.toLowerCase()) ? `${help} Google: ${clean}` : help;
  if (clean) return clean;
  return raw ? `AdMob error ${raw}.` : 'AdMob reported an error with no code.';
}

/** Whether the native Google Mobile Ads module exists in this build. */
export function adsModuleAvailable(): boolean {
  return Platform.OS === 'android' && loadModule() !== null;
}

type AdsModule = typeof import('react-native-google-mobile-ads');

let cached: AdsModule | null | undefined;
let initialized = false;

function loadModule(): AdsModule | null {
  if (Platform.OS !== 'android') return null;
  if (cached !== undefined) return cached;
  try {
    // Lazy require — never executed on web, so the browser bundle never
    // touches the native module.
    cached = require('react-native-google-mobile-ads') as AdsModule;
  } catch {
    cached = null;
  }
  return cached;
}

async function ensureInit(): Promise<AdsModule | null> {
  const ads = loadModule();
  if (!ads) return null;
  try {
    if (!initialized) {
      await ads.default().initialize();
      initialized = true;
    }
  } catch {
    // Already initialized (or init failed once) — try serving anyway.
  }
  return ads;
}

/**
 * Shows a REAL AdMob rewarded video full-screen.
 * Resolves 'earned' only when Google confirms the reward — the unlock.
 * Resolves 'failed' when the ad cannot load/show (web preview, no fill,
 * skipped early). NEVER fake-grants a reward.
 */
export async function showRewardedAd(): Promise<'earned' | 'failed'> {
  const ads = await ensureInit();
  if (!ads) return 'failed';
  const { RewardedAd, RewardedAdEventType, AdEventType } = ads;
  const REWARDED_UNIT = getAdUnit('rewarded');
  return new Promise((resolve) => {
    let done = false;
    let earned = false;
    let unsubs: Array<() => void> = [];
    const finish = (result: 'earned' | 'failed') => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      unsubs.forEach((u) => {
        try {
          u();
        } catch {
          /* ignore */
        }
      });
      resolve(result);
    };
    const guard = setTimeout(() => finish('failed'), 45000);

    try {
      const ad = RewardedAd.createForAdRequest(REWARDED_UNIT);
      unsubs = [
        ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
          try {
            void ad.show();
          } catch {
            finish('failed');
          }
        }),
        ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
          earned = true;
        }),
        ad.addAdEventListener(AdEventType.CLOSED, () => finish(earned ? 'earned' : 'failed')),
        ad.addAdEventListener(AdEventType.ERROR, () => finish('failed')),
      ];
      ad.load();
    } catch {
      finish('failed');
    }
  });
}

/**
 * Shows a REAL AdMob interstitial (used by Apply Now).
 * Resolves 'shown' after the ad was displayed and closed;
 * 'unavailable' when no ad could be shown (web preview / no fill).
 */
export async function showInterstitialAd(): Promise<'shown' | 'unavailable'> {
  const ads = await ensureInit();
  if (!ads) return 'unavailable';
  const { InterstitialAd, AdEventType } = ads;
  const INTERSTITIAL_UNIT = getAdUnit('interstitial');
  return new Promise((resolve) => {
    let done = false;
    let unsubs: Array<() => void> = [];
    const finish = (result: 'shown' | 'unavailable') => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      unsubs.forEach((u) => {
        try {
          u();
        } catch {
          /* ignore */
        }
      });
      resolve(result);
    };
    const guard = setTimeout(() => finish('unavailable'), 30000);

    try {
      const ad = InterstitialAd.createForAdRequest(INTERSTITIAL_UNIT);
      unsubs = [
        ad.addAdEventListener(AdEventType.LOADED, () => {
          try {
            void ad.show();
          } catch {
            finish('unavailable');
          }
        }),
        ad.addAdEventListener(AdEventType.CLOSED, () => finish('shown')),
        ad.addAdEventListener(AdEventType.ERROR, () => finish('unavailable')),
      ];
      ad.load();
    } catch {
      finish('unavailable');
    }
  });
}

