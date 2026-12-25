import Constants from 'expo-constants';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { isSupabaseConfigured } from '@/lib/supabase';
import { colors } from '@/lib/theme';

/**
 * Startup crash visibility for RELEASE builds.
 *
 * In release, a fatal JS error normally kills the app silently ("keeps
 * stopping") and nobody can tell why. These three layers make every
 * startup failure visible on screen instead:
 *
 *  1. installFatalErrorHandler — ErrorUtils handler that shows the error
 *     in an Alert instead of dying (release only; dev keeps LogBox).
 *  2. AppErrorBoundary — catches render-phase errors inside the root
 *     layout and prints them on a full-screen report.
 *  3. ConfigMissingScreen — shown when the baked-in EXPO_PUBLIC_*
 *     environment is incomplete, listing exactly which variable is
 *     missing so a bad CI build is obvious from the phone.
 */

const ENV_VARS: Array<{ name: string; optional?: boolean }> = [
  { name: 'EXPO_PUBLIC_SUPABASE_URL' },
  { name: 'EXPO_PUBLIC_SUPABASE_ANON_KEY' },
  { name: 'EXPO_PUBLIC_GEMINI_API_KEY', optional: true },
  { name: 'EXPO_PUBLIC_GEMINI_MODEL', optional: true },
];

export function installFatalErrorHandler(): void {
  if (__DEV__) return; // dev has LogBox
  const g = globalThis as {
    __fatalHandlerInstalled?: boolean;
    ErrorUtils?: {
      setGlobalHandler?: (h: (e: unknown, fatal: boolean) => void) => void;
    };
  };
  if (g.__fatalHandlerInstalled) return;
  g.__fatalHandlerInstalled = true;
  g.ErrorUtils?.setGlobalHandler?.((error, _isFatal) => {
    const message = String(
      (error as { message?: string })?.message ?? error ?? 'Unknown error',
    );
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { Alert } = require('react-native');
      // No buttons — dismissing leaves the app alive so the user can
      // screenshot the exact error instead of an instant silent crash.
      Alert.alert('App error (fatal)', message.slice(0, 500));
    } catch {
      // If even Alert fails there is nothing more we can do here.
    }
    // Deliberately do NOT rethrow: keeping the process alive lets the
    // user read and screenshot the message.
  });
}

type BoundaryProps = { children: React.ReactNode };
type BoundaryState = { error: Error | null };

export class AppErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render(): React.ReactNode {
    const { error } = this.state;
    if (error) {
      return (
        <View style={styles.screen}>
          <Text style={styles.title}>Something broke while starting</Text>
          <ScrollView style={styles.scroll}>
            <Text style={styles.body}>{error.name}: {error.message}</Text>
            <Text style={styles.stack}>{error.stack ?? ''}</Text>
          </ScrollView>
          <Text style={styles.hint}>📸 Screenshot this screen and send it to the developer.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

function EnvRow({ name, optional }: { name: string; optional?: boolean }): React.JSX.Element {
  const value = (process.env as Record<string, string | undefined>)[name];
  const ok = Boolean(value && value.trim());
  return (
    <View style={styles.row}>
      <Text style={styles.rowName}>{name}{optional ? ' (optional)' : ''}</Text>
      <Text style={[styles.rowState, { color: ok ? '#4ADE80' : '#F87171' }]}>
        {ok ? '✅ set' : '❌ MISSING'}
      </Text>
    </View>
  );
}

export function ConfigMissingScreen(): React.JSX.Element {
  const cfg = Constants.expoConfig;
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Build configuration problem</Text>
      <Text style={styles.sub}>
        This APK was built without the app&apos;s required environment. The app
        cannot reach its database, so it stopped instead of failing silently.
      </Text>
      <View style={styles.card}>
        {ENV_VARS.map((v) => <EnvRow key={v.name} name={v.name} optional={v.optional} />)}
      </View>
      <View style={styles.card}>
        <Text style={styles.meta}>App: {cfg?.name ?? '?'} v{cfg?.version ?? '?'}</Text>
        <Text style={styles.meta}>Package: {cfg?.android?.package ?? '?'}</Text>
        <Text style={styles.meta}>
          Native build: {Constants.nativeApplicationVersion ?? '?'} ({Constants.nativeBuildVersion ?? '?'})
        </Text>
      </View>
      <Text style={styles.hint}>📸 Screenshot this screen and send it to the developer.</Text>
    </View>
  );
}

/** Wraps the root: env screen first, then error boundary, then the app. */
export function StartupGuard({ children }: { children: React.ReactNode }): React.JSX.Element {
  installFatalErrorHandler();
  if (!isSupabaseConfigured) {
    return <ConfigMissingScreen />;
  }
  return <AppErrorBoundary>{children}</AppErrorBoundary>;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    padding: 24,
    paddingTop: 72,
    gap: 14,
  },
  scroll: { flexShrink: 1 },
  title: { color: '#F87171', fontSize: 22, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowName: { color: colors.text, fontSize: 12, flex: 1 },
  rowState: { fontSize: 12, fontWeight: '700' },
  body: { color: '#FCA5A5', fontSize: 14, fontWeight: '700' },
  stack: { color: colors.textMuted, fontSize: 10, lineHeight: 14 },
  meta: { color: colors.text, fontSize: 12 },
  hint: { color: colors.textMuted, fontSize: 12 },
});
