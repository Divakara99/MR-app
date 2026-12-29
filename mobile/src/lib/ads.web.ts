/**
 * Web build of the ads module — the AdMob SDK is native-only, so the
 * browser preview resolves THIS file (Metro prefers .web.ts) and never
 * bundles react-native-google-mobile-ads. Real ads serve on Android.
 * Results are honest: unlock never fake-grants without a real ad.
 *
 * ⚠️ Every name src/lib/ads.ts exports that a screen imports MUST be re-exported
 * here too. TypeScript cannot catch a mismatch — it only ever type-checks the
 * non-.web file — so a missing export here becomes a runtime
 * "undefined is not a function" the moment Admin → Settings renders on web.
 * That is exactly what happened when the AdMob self-test card (adsModuleAvailable,
 * getLastBannerAttempt, adCodeLabel, explainAdError) shipped. tools/smoke now pins
 * the two export lists against each other so it cannot repeat.
 */

export async function showRewardedAd(): Promise<'earned' | 'failed'> {
  return 'failed';
}

export const BANNER_UNIT = 'ca-app-pub-3694622521401615/4502467616';

export async function showInterstitialAd(): Promise<'shown' | 'unavailable'> {
  return 'unavailable';
}

export type BannerAttempt = {
  at: number;
  unitId: string;
  ok: boolean;
  code: string;
  message: string;
};

/** No native module on web, so there is nothing to record and nothing to report. */
export function recordBannerAttempt(_attempt: BannerAttempt): void {
  /* no-op on web */
}

export function getLastBannerAttempt(): BannerAttempt | null {
  return null;
}

export function adCodeLabel(code: string): string {
  return code ? `WEB — NO NATIVE ADS (${code})` : 'WEB — NO NATIVE ADS';
}

export function explainAdError(_code: string, _message = ''): string {
  return 'The browser preview cannot request AdMob ads. Run the self-test in the Android build.';
}

export function adsModuleAvailable(): boolean {
  return false;
}
