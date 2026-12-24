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
