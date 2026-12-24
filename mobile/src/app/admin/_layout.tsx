import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/context/auth';
import { checkIsAdmin } from '@/lib/admin';
import { colors as Colors } from '@/lib/theme';

/**
 * Admin area — ONLY for the App Founder's registered Auth account.
 * Signed-out visitors go to Welcome; signed-in non-admins are bounced
 * back to the jobs feed. The server repeats the same check inside every
 * admin RPC, so this is route hygiene, not the security boundary.
 */
export default function AdminLayout() {
  const { session, loading } = useAuth();
  const [adminState, setAdminState] = useState<'checking' | 'ok' | 'no'>('checking');

  useEffect(() => {
    if (!session) {
      setAdminState('no');
      return;
    }
    let active = true;
    checkIsAdmin(session.user.id)
      .then((ok) => active && setAdminState(ok ? 'ok' : 'no'))
      .catch(() => active && setAdminState('no'));
    return () => {
      active = false;
    };
  }, [session]);

  if (loading || (session && adminState === 'checking')) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#0A4D8C" />
      </View>
    );
  }
  if (!session) return <Redirect href="/welcome" />;
  if (adminState === 'no') return <Redirect href="/" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
