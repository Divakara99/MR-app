import { Redirect, Tabs } from 'expo-router';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import type { ColorValue } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import { colors } from '@/lib/theme';

/** Splash-grade boot view: shown while the session AND role are unresolved,
 *  so no role ever sees another role's home screen, even for a frame. */
function BootView() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.primaryDark }} edges={['top']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <Image
          source={require('@/assets/images/icon.png')}
          style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: '#fff' }}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color="#fff" />
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontWeight: '800', fontSize: 13 }}>
          Preparing your dashboard…
        </Text>
      </View>
    </SafeAreaView>
  );
}

const tabIcon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ fontSize: 18, color }}>{glyph}</Text>;
  };

export default function TabsLayout() {
  const { session, loading, role, roleSettled } = useAuth();

  if (loading) return <BootView />;
  if (!session) return <Redirect href="/welcome" />;
  // GATE REMOVED (owner directive, 31 Dec). The provider guarantees this state is
  // transient-to-empty: a restored session opens from its CACHED role immediately (the
  // server answer is verified in the background), and a session that can neither be
  // confirmed nor falls back to a cache is dropped locally back to the sign-in form.
  // The one-frame splash here keeps its original job — a Recruiter/Admin never blinks
  // into the Job Seeker feed — without ever becoming the stuck "Checking" screen.
  if (!roleSettled) return <BootView />;
  if (role === 'recruiter') return <Redirect href="/recruiters" />;
  if (role === 'admin') return <Redirect href="/admin" />;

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
        {/* Plans is a real screen reached from the Account tab list
            ("Plans & Benefits") — registered but hidden from the tab bar. */}
        <Tabs.Screen
          name="plans"
          options={{ href: null, title: 'Plans' }}
        />
        <Tabs.Screen
          name="profile"
          options={{ title: 'Account', tabBarIcon: tabIcon('👤') }}
        />
      </Tabs>
    </SafeAreaView>
  );
}
