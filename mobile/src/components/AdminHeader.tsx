import { router } from 'expo-router';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth';
import { colors as Colors } from '@/lib/theme';

/**
 * One blue admin header: title + ADMIN badge + Logout, plus an icon-only back
 * arrow. `showBack={false}` is REQUIRED for the Admin home screen — a back
 * button there would drop the founder onto the Job Seeker feed / login.
 */
export function AdminHeader({
  title,
  onBack,
  showBack = true,
}: {
  title: string;
  onBack?: () => void;
  showBack?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { signOut } = useAuth();

  const confirmSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void signOut().catch(() => Alert.alert('Sign Out', 'Could not sign out. Try again.'));
        },
      },
    ]);
  };

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      <View style={styles.row}>
        {showBack ? (
          <TouchableOpacity
            accessibilityLabel="Back"
            hitSlop={12}
            onPress={onBack ?? (() => router.back())}
            style={styles.back}
          >
            <Text style={styles.backGlyph}>‹</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.backSpace} />
        )}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>ADMIN</Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="Sign out"
          hitSlop={12}
          onPress={confirmSignOut}
          style={styles.logout}
        >
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backSpace: { width: 8 },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: { color: '#fff', fontSize: 26, lineHeight: 28, fontWeight: '700' },
  title: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '800' },
  badge: {
    backgroundColor: '#fbbf24',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeText: { color: '#0b1220', fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  logout: {
    backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  logoutText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.3 },
});
