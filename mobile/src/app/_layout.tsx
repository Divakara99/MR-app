import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/context/auth';
import { JobsProvider } from '@/context/jobs';
import { installWebAlertShim } from '@/lib/webAlert';
import { colors } from '@/lib/theme';

// RN Alert is a no-op on web — every confirm dialog (Sign Out, Share,
// deletes) would silently do nothing in the browser. Patch it once.
installWebAlertShim();

export default function RootLayout() {
  return (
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
  );
}
