import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/context/auth';
import { JobsProvider } from '@/context/jobs';
import { installTouchNoiseFilter, installWebAlertShim } from '@/lib/webAlert';
import { StartupGuard } from '@/lib/startupDiagnostics';
import { colors } from '@/lib/theme';

// RN Alert is a no-op on web — every confirm dialog (Sign Out, Share,
// deletes) would silently do nothing in the browser. Patch it once.
installWebAlertShim();

export default function RootLayout() {
  // Install AFTER first render: Expo's LogBox wraps console.error when the
  // entry module loads, so the touch-noise filter has to sit OUTSIDE that
  // wrapper to stop the red toast from ever being recorded.
  useEffect(() => {
    installTouchNoiseFilter();
  }, []);

  return (
    <StartupGuard>
      <SafeAreaProvider>
        <AuthProvider>
          <JobsProvider>
            <StatusBar style="light" />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="job/[id]" />
            </Stack>
          </JobsProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </StartupGuard>
  );
}
