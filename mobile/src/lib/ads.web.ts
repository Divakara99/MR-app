/**
 * Web build of the ads module — the AdMob SDK is native-only, so the
 * browser preview resolves THIS file (Metro prefers .web.ts) and never
 * bundles react-native-google-mobile-ads. Real ads serve on Android.
 * Results are honest: unlock never fake-grants without a real ad.
 */

export async function showRewardedAd(): Promise<'earned' | 'failed'> {
  return 'failed';
}

export const BANNER_UNIT = 'ca-app-pub-3694622521401615/4502467616';

export async function showInterstitialAd(): Promise<'shown' | 'unavailable'> {
  return 'unavailable';
}

