import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';

import { useAuth } from '@/context/auth';
import { useAdsAllowed } from '@/lib/adAccess';
import { BANNER_UNIT } from '@/lib/ads';
import { colors } from '@/lib/theme';

/**
 * A REAL AdMob banner — the same live unit the retired shell app used
 * (ca-app-pub-3694622521401615/4502467616), now served inside the Expo app.
 *
 * Deliberate behaviours:
 *  • Self-gating. It reads the role + plan itself (adRules.ts) and renders
 *    NOTHING for Admins and for Job Seekers on an active Starter/Pro plan, so a
 *    screen can never forget the rules by pasting the component in the wrong
 *    place.
 *  • Zero space until an ad actually loads. `height: 0` + `overflow: hidden`
 *    keeps the native view mounted so it can fetch, and the moment Google
 *    returns an ad the wrapper expands. No fill, no console module, Expo Go,
 *    web preview → the layout is untouched. This is what stops the grey gap and
 *    the bottom-bar overlap this app has been bitten by before.
 *  • In-flow, never absolutely positioned. It is placed as the LAST element of
 *    the scrolling content, so it physically cannot cover a button, a tab bar
 *    or a sheet footer.
 *  • Dies quietly on error (no retry storm, no leftover space).
 *  • Width is measured by onLayout, so the adaptive banner matches the real
 *    container instead of guessing the device width.
 */

type NativeBannerProps = {
  unitId: string;
  size: string;
  width?: number;
  requestOptions?: { requestNonPersonalizedAdsOnly?: boolean };
  onAdLoaded?: () => void;
  onAdFailedToLoad?: (error: Error) => void;
};

type NativeAdsModule = {
  BannerAd: ComponentType<NativeBannerProps>;
  BannerAdSize: Record<string, string>;
};

let nativeModule: NativeAdsModule | null | undefined;

/** Lazy require — never executed on web, so the browser bundle stays native-free. */
function loadNative(): NativeAdsModule | null {
  if (nativeModule !== undefined) return nativeModule;
  try {
    nativeModule = require('react-native-google-mobile-ads') as NativeAdsModule;
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

type Props = {
  /**
   * `anchor` = the bottom of a screen or list (revenue-optimal LARGE_ANCHORED size).
   * `inline` = inside scrolling content (INLINE_ADAPTIVE size, designed for it).
   */
  variant?: 'anchor' | 'inline';
  /** Extra gap above the hairline separator, so the ad never touches a card. */
  gap?: number;
  testID?: string;
};

export function BannerAd({ variant = 'anchor', gap = 22, testID = 'banner-ad' }: Props) {
  const { role, session } = useAuth();
  const adsAllowed = useAdsAllowed(role, session?.user.id ?? null);

  const [status, setStatus] = useState<'loading' | 'shown' | 'dead'>('loading');
  // Seeded with the obvious width so the fetch starts on the very first frame
  // even if onLayout is late; the measured value below then corrects it.
  const [width, setWidth] = useState(() => Math.round(Dimensions.get('window').width));

  // Becoming allowed again (plan expired, cache invalidated after a purchase)
  // must re-attempt the fetch instead of inheriting a previous 'dead' verdict.
  useEffect(() => {
    if (!adsAllowed) return;
    setStatus('loading');
  }, [adsAllowed]);

  if (Platform.OS !== 'android' || !adsAllowed) return null;
  const Native = loadNative();
  if (!Native) return null;

  const size =
    variant === 'inline'
      ? Native.BannerAdSize.INLINE_ADAPTIVE_BANNER
      : Native.BannerAdSize.LARGE_ANCHORED_ADAPTIVE_BANNER;

  const onLayout = (e: LayoutChangeEvent) => {
    const measured = Math.round(e.nativeEvent.layout.width);
    // Only a real change matters — resizing an adaptive banner re-requests an ad.
    if (measured > 200 && Math.abs(measured - width) > 8) setWidth(measured);
  };

  if (status === 'dead') return null;

  return (
    <View
      testID={testID}
      onLayout={onLayout}
      style={[styles.wrapper, status !== 'shown' && styles.collapsed, { marginTop: gap }]}
    >
      {status === 'shown' ? <View style={styles.rule} /> : null}
      <Native.BannerAd
        unitId={BANNER_UNIT}
        size={size}
        width={width}
        onAdLoaded={() => setStatus('shown')}
        onAdFailedToLoad={() => setStatus('dead')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  // Reserving no space while loading is what keeps the list from jumping and
  // the bottom navigation clear: nothing is rendered until Google has an ad.
  collapsed: {
    height: 0,
    overflow: 'hidden',
  },
  rule: {
    alignSelf: 'stretch',
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginBottom: 8,
  },
});
