import { Platform } from 'react-native';

/**
 * REAL AdMob ads — no sponsored placeholders, no fake videos.
 * Unlock grants ONLY after a real rewarded ad is earned (AdMob policy
 * compliant reward). Apply plays a real interstitial when one is ready.
 *
 * Native Android: real Google ads from the live ad units.
 * Web preview: the module is native-only, so calls resolve 'unavailable'
 * / 'failed' — the UI tells the truth instead of faking a video.
 *
 * Every unit id below must exist under AdMob app
 * ca-app-pub-3694622521401615~3240843484 (Apps → Pharma Jobs Sales → Ad units,
 * with the "Ad unit serving type" filter set to Standard). These IDs are
 * compiled into the APK: changing one needs a new build, not a config push.
 */

const REWARDED_UNIT = 'ca-app-pub-3694622521401615/5019287023';
const INTERSTITIAL_UNIT = 'ca-app-pub-3694622521401615/6901400241';

/**
 * Anchor / in-content banner, rendered by <BannerAd /> (src/components).
 * Who may see it is decided by src/lib/adRules.ts — Admins and Job Seekers on a
 * live Starter/Pro plan never do.
 */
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

/** Google's AdView error codes, in words a non-developer can act on. */
export function explainAdError(code: string, message = ''): string {
  const map: Record<string, string> = {
    '0': 'Internal AdMob error — common while a new app or ad unit is still being approved.',
    '1': 'Invalid ad size requested.',
    '2': 'Invalid ad request.',
    '3': 'No fill — AdMob had no ad to serve. Normal for a brand-new app/unit until Ads approval finishes.',
    '4': 'Network error on the device.',
    '5': 'Invalid ad unit ID — this unit does not belong to the AdMob app compiled into the build.',
    '6': 'Banner too small for this screen width.',
    '7': 'Internal error, ad cache unavailable.',
    '8': 'Ad size not supported on this device.',
  };
  const known = map[String(code).trim()];
  if (known) return known;
  return message ? `AdMob error ${code}: ${message}` : `AdMob error ${code}.`;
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

