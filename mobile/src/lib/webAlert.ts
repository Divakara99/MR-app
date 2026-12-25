import { Alert, Platform } from 'react-native';

/**
 * React Native's Alert is a NO-OP on web — which made every confirm dialog
 * (Sign Out, Share fallback, deletes, rejections) silently do nothing in the
 * browser preview. This shim re-implements Alert.alert on web with native
 * window.alert / window.confirm, preserving the cancel/confirm button
 * semantics the screens already use. Native builds are untouched.
 */
export function installWebAlertShim(): void {
  if (Platform.OS !== 'web') return;
  const anyAlert = Alert as unknown as {
    alert: (
      title: string,
      message?: string,
      buttons?: { text?: string; style?: string; onPress?: () => void }[],
    ) => void;
  };
  anyAlert.alert = (title, message, buttons) => {
    const head = message ? `${title}\n\n${message}` : title;
    if (!buttons || buttons.length === 0) {
      window.alert(head);
      return;
    }
    const cancel = buttons.find((b) => b.style === 'cancel');
    const primary =
      buttons.find((b) => b.style === 'destructive') ??
      buttons.find((b) => b.style !== 'cancel') ??
      buttons[buttons.length - 1];
    const ok = window.confirm(head);
    const pressed = ok ? primary : (cancel ?? (ok ? primary : buttons[buttons.length - 1]));
    pressed?.onPress?.();
  };
}

/**
 * react-native-web's touch-history bookkeeping logs this DEV-only
 * console.error whenever a finger moves across the preview iframe boundary
 * (lands on the Arena page, slides into the app) or during two-finger
 * gestures: the surviving finger was never recorded as a touch-start, so the
 * "single active touch" lookup fails. It is diagnostic-only — taps keep
 * working — but it popped a red toast on every page of the browser preview
 * and never ships in a release build.
 *
 * Must run AFTER Expo's LogBox has wrapped console.error (i.e. from a
 * useEffect, never at module load): this filter then sits outermost, so the
 * message is dropped before LogBox ever records a toast. Exactly that one
 * message is filtered; every other console.error passes through untouched.
 */
let touchNoiseFiltered = false;
export function installTouchNoiseFilter(): void {
  if (Platform.OS !== 'web' || touchNoiseFiltered) return;
  touchNoiseFiltered = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    // Match on any argument (RN may prepend/append context to the message).
    if (args.some((a) => typeof a === 'string' && a.includes('Cannot find single active touch.'))) return;
    original(...args);
  };
}
