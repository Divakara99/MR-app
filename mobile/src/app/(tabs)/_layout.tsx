import { Redirect, Tabs } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { useAuth } from '@/context/auth';
import { colors } from '@/lib/theme';

function BootView() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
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
      <Tabs.Screen
        name="plans"
        options={{ title: 'Plans', tabBarIcon: tabIcon('👑') }}
      />
      {/* Payment is a real screen reached from Plans/Account rows — keep it
          registered with the tabs navigator but hidden from the tab bar. */}
      <Tabs.Screen
        name="payment"
        options={{ href: null, title: 'Payment' }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Account', tabBarIcon: tabIcon('👤') }}
      />
    </Tabs>
  );
}
