import { Redirect, Tabs } from 'expo-router';
import { ActivityIndicator, Image, Text, TouchableOpacity, View } from 'react-native';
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
  const { session, loading, role, roleSettled, roleError, refreshRole, signOut } = useAuth();

  if (loading) return <BootView />;
  if (!session) return <Redirect href="/welcome" />;
  // The server could not confirm this account's role (offline / RLS hiccup).
  // Offer a way out instead of a permanent spinner or a guessed dashboard.
  if (roleError && !role) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.primaryDark }} edges={['top', 'bottom']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 }}>
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15, textAlign: 'center' }}>
            Could not confirm your account
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12.5, textAlign: 'center', fontWeight: '600', lineHeight: 18 }}>
            Your internet connection dropped while checking your role. Nothing was lost — retry, or
            sign in again.
          </Text>
          <TouchableOpacity
            onPress={() => void refreshRole()}
            style={{ backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 24, paddingVertical: 11 }}
          >
            <Text style={{ color: colors.primaryDark, fontWeight: '900', fontSize: 13.5 }}>↻ Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void signOut()} hitSlop={8}>
            <Text style={{ color: 'rgba(255,255,255,0.75)', fontWeight: '800', fontSize: 12.5, textDecorationLine: 'underline' }}>
              Sign out
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }
  // Strict role separation on launch / session restore. The role must be
  // FULLY resolved before anything renders: without this gate a Recruiter or
  // Admin briefly sees the Job Seeker feed (the reported blink), because the
  // session arrives from storage a beat before the role query answers.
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
