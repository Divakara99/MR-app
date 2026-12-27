import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';

import { useAuth } from '@/context/auth';
import { checkIsAdmin } from '@/lib/admin';
import { openExternal } from '@/lib/open';
import { supabase } from '@/lib/supabase';
import {
  APP_VERSION,
  PLAY_STORE_URL,
  colors,
  radius,
} from '@/lib/theme';

const founderPhoto = require('@/assets/images/founder.jpg');

const Row = ({
  glyph,
  label,
  value,
  onPress,
  danger,
}: {
  glyph: string;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
}) => (
  <TouchableOpacity
    style={styles.row}
    onPress={onPress}
    disabled={!onPress}
    activeOpacity={onPress ? 0.7 : 1}
  >
    <Text style={styles.rowGlyph}>{glyph}</Text>
    <View style={styles.rowBody}>
      <Text style={[styles.rowLabel, danger && { color: colors.danger }]}>{label}</Text>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
    </View>
    {onPress ? <Text style={styles.rowChevron}>›</Text> : null}
  </TouchableOpacity>
);

export default function ProfileScreen() {
  const { session, signOut, role: resolvedRole } = useAuth();
  const [busy, setBusy] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [memberRole, setMemberRole] = useState('');

  // The auth context has already resolved this member's role, so the Account
  // tab paints with the correct role immediately instead of waiting on a
  // second identical RPC (that round-trip was the "Profile opens slowly" lag).
  useEffect(() => {
    if (resolvedRole) setMemberRole(resolvedRole);
  }, [resolvedRole]);

  useEffect(() => {
    let active = true;
    if (session?.user.id) {
      checkIsAdmin(session.user.id)
        .then((ok) => active && setIsAdminUser(ok))
        .catch(() => undefined);
    } else {
      setIsAdminUser(false);
    }
    void supabase
      .rpc('list_auth_profiles_for_current_user')
      .then(
        ({ data }) => {
          if (active && Array.isArray(data) && data.length > 0) {
            setMemberRole((data[0] as { role: string }).role ?? '');
          }
        },
        () => undefined,
      );
    return () => {
      active = false;
    };
  }, [session?.user.id]);

  const email = session?.user.email ?? '';
  const initials = (email[0] || 'P').toUpperCase();
  const memberSince = session?.user.created_at
    ? new Date(session.user.created_at).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';
  const appVersion = Constants.expoConfig?.version ?? APP_VERSION;

  const shareApp = async () => {
    try {
      await Share.share({
        message: `Pharma Jobs Sales — The MR to NSM Jobs Network. Find verified pharma jobs from MR to NSM and apply on the go: ${PLAY_STORE_URL}`,
        url: PLAY_STORE_URL,
        title: 'Pharma Jobs Sales',
      });
    } catch {
      // Desktop browsers may not support the share sheet — offer the link.
      Alert.alert('Share App', PLAY_STORE_URL, [
        {
          text: 'Open Play Store',
          onPress: () => openExternal(PLAY_STORE_URL, 'Could not open the Play Store.'),
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  // Privacy Policy lives inside the app (Legal & Support screen, Privacy tab)
  // — the external privacy-policy.html URL never existed on the website, so
  // the in-app copy is the single source of truth.
  const openPrivacy = () => {
    router.push('/legal');
  };

  const confirmSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          void signOut()
            .catch(() => Alert.alert('Sign Out', 'Could not sign out. Try again.'))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  return (
    <View style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <Text style={styles.subtitle}>Your account & app settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} style={{ flex: 1 }}>
        <View style={styles.accountCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={styles.accountInfo}>
            <Text style={styles.email} numberOfLines={1}>
              {email || 'Not signed in'}
            </Text>
            <Text style={styles.memberSince}>Member since {memberSince}</Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>APP</Text>
        <View style={styles.group}>
          <Row glyph="👑" label="My Plan & Subscription" onPress={() => router.navigate('/plans')} />
          <Row glyph="📨" label="Applied Jobs" onPress={() => router.push('/applied-jobs')} />
          <Row glyph="👤" label="My Profile" onPress={() => router.push('/my-profile')} />
          <Row glyph="🎫" label="My Tickets" onPress={() => router.push('/my-tickets')} />
          <Row glyph="🔗" label="Share App" onPress={() => void shareApp()} />
          <Row glyph="🔒" label="Privacy Policy & Legal" onPress={openPrivacy} />
        </View>

        {isAdminUser && (
          <>
            <Text style={styles.sectionLabel}>ADMIN</Text>
            <View style={styles.group}>
              <Row glyph="👑" label="Admin Dashboard" onPress={() => router.push('/admin')} />
            </View>
          </>
        )}

        <Text style={styles.sectionLabel}>SERVICES</Text>
        <View style={styles.group}>
          <Row glyph="➕" label="Post a Vacancy" onPress={() => router.push('/post-vacancy')} />
          {memberRole === 'recruiter' || isAdminUser ? (
            <Row glyph="🏢" label="For Recruiters" onPress={() => router.push('/recruiters')} />
          ) : null}
          {memberRole === 'recruiter' || isAdminUser ? (
            <Row glyph="👥" label="Candidates List" onPress={() => router.push('/candidates')} />
          ) : null}
        </View>

        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.group}>
          <Row
            glyph="↩️"
            label={busy ? 'Signing out…' : 'Sign Out'}
            onPress={confirmSignOut}
            danger
          />
        </View>

        <Text style={styles.footer}>Pharma Jobs Sales • The MR to NSM Jobs Network</Text>
        <Text style={styles.footerMuted}>Since 2026 • Managed by M Divakar Reddy</Text>
        <View style={styles.group}>
          <Row glyph="📱" label="App version" value={`v${appVersion}`} />
        </View>

        {/* App founder — shown beside the version for authenticity */}
        <View style={styles.founderCard}>
          <Image source={founderPhoto} style={styles.founderPhoto} />
          <View style={styles.founderBody}>
            <Text style={styles.founderName}>M Divakar Reddy</Text>
            <Text style={styles.founderRole}>App Founder • Since 2026</Text>
            <Text style={styles.founderNote}>The MR to NSM Jobs Network — managed personally with verified vacancies only.</Text>
          </View>
        </View>

        {/* Delete account — intentionally small & subtle text link */}
        {memberRole === 'seeker' ? (
          <Text style={styles.deleteLink} onPress={() => router.push('/delete-account')}>
            Delete Account
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  deleteLink: {
    fontSize: 13,
    color: '#DC2626',
    opacity: 0.75,
    textAlign: 'center',
    marginTop: 18,
    textDecorationLine: 'underline',
  },
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  title: { fontSize: 21, fontWeight: '900', color: colors.white },
  subtitle: { marginTop: 3, fontSize: 12, fontWeight: '700', color: '#BBD9F2' },
  body: { padding: 16 },
  accountCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 24, fontWeight: '900', color: colors.primary },
  accountInfo: { flex: 1 },
  email: { fontSize: 15.5, fontWeight: '800', color: colors.text },
  memberSince: { marginTop: 3, fontSize: 12.5, color: colors.textMuted, fontWeight: '600' },
  sectionLabel: {
    marginTop: 22,
    marginBottom: 8,
    marginLeft: 4,
    fontSize: 11.5,
    fontWeight: '900',
    color: colors.textMuted,
    letterSpacing: 0.8,
  },
  group: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 12,
  },
  rowGlyph: { fontSize: 17, width: 24, textAlign: 'center' },
  rowBody: { flex: 1 },
  rowLabel: { fontSize: 14.5, fontWeight: '800', color: colors.text },
  rowValue: { marginTop: 2, fontSize: 12.5, color: colors.textMuted, fontWeight: '600' },
  rowChevron: { fontSize: 22, color: '#CBD5E1', fontWeight: '700' },
  footer: {
    marginTop: 26,
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textMuted,
  },
  founderCard: {
    marginTop: 12,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  founderPhoto: { width: 54, height: 54, borderRadius: 27 },
  founderBody: { flex: 1 },
  founderName: { fontSize: 14.5, fontWeight: '900', color: colors.text },
  founderRole: { marginTop: 2, fontSize: 11.5, fontWeight: '800', color: colors.primary },
  founderNote: { marginTop: 3, fontSize: 11, color: colors.textMuted, fontWeight: '600', lineHeight: 15 },
  footerMuted: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: 11.5,
    color: '#94A3B8',
    fontWeight: '600',
  },
});
