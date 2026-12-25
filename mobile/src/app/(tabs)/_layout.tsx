import { Redirect, Tabs } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import type { ColorValue } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import { colors } from '@/lib/theme';

function BootView() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    </SafeAreaView>
  );
}

const tabIcon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ fontSize: 18, color }}>{glyph}</Text>;
  };

export default function TabsLayout() {
  const { session, loading } = useAuth();

  if (loading) return <BootView />;
  if (!session) return <Redirect href="/welcome" />;

  return (
    // Top inset here covers every tab screen (status bar). The bottom inset
    // is handled natively by the bottom tab bar itself — padding it here too
    // would double the gap above the navigation bar.
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: '#94A3B8',
          tabBarStyle: {
            backgroundColor: colors.white,
            borderTopColor: colors.border,
          },
          tabBarLabelStyle: { fontWeight: '800', fontSize: 11 },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ title: 'Jobs', tabBarIcon: tabIcon('💼') }}
        />
        <Tabs.Screen
          name="saved"
          options={{ title: 'Saved', tabBarIcon: tabIcon('🔖') }}
        />
        <Tabs.Screen
          name="ai"
          options={{ title: 'AI Chat', tabBarIcon: tabIcon('✨') }}
        />
        {/* Plans & Payment are real screens reached from the Account tab's APP
            list ("Plans & Benefits", "Payment & My Plan") — keep them registered
            with the tabs navigator but hidden from the tab bar. */}
        <Tabs.Screen
          name="plans"
          options={{ href: null, title: 'Plans' }}
        />
        <Tabs.Screen
          name="payment"
          options={{ href: null, title: 'Payment' }}
        />
        <Tabs.Screen
          name="profile"
          options={{ title: 'Account', tabBarIcon: tabIcon('👤') }}
        />
      </Tabs>
    </SafeAreaView>
  );
}
