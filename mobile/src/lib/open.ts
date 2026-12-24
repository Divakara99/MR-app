import { Alert, Linking, Platform } from 'react-native';

/**
 * Opens an external URL the reliable way on each platform:
 * - web preview: NEW browser tab (the app stays alive behind it — Linking
 *   would navigate the single-page app away and often silently fails),
 * - native: normal app switch (browser, WhatsApp, dialer…).
 */
export function openExternal(url: string, failMessage = 'Could not open the browser right now.'): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    Alert.alert('Pharma Jobs Sales', failMessage);
    return;
  }
  Linking.openURL(url).catch(() => Alert.alert('Pharma Jobs Sales', failMessage));
}
