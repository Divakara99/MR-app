/**
 * Web build of the banner slot. The AdMob SDK is native-only, so the browser
 * preview resolves THIS file (Metro prefers .web.tsx) and renders no ad, no
 * container and no reserved space — exactly like src/lib/ads.web.ts, which
 * refuses to fake a rewarded video. Real banners serve on Android only.
 */
export function BannerAd(_props?: { variant?: 'anchor' | 'inline'; gap?: number; testID?: string }) {
  return null;
}
