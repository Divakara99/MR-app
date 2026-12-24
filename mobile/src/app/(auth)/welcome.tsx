import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import {
  colors,
  PRIVACY_POLICY_URL,
  radius,
  WEBSITE_URL,
} from '@/lib/theme';

type Role = 'seeker' | 'recruiter';

const founderPhoto = require('@/assets/images/founder.jpg');
const brandLogo = require('@/assets/images/icon.png');

export default function WelcomeScreen() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [role, setRole] = useState<Role | null>(null);
  const taps = useRef<{ count: number; timer: ReturnType<typeof setTimeout> | null }>({
    count: 0,
    timer: null,
  });

  useEffect(
    () => () => {
      if (taps.current.timer) clearTimeout(taps.current.timer);
    },
    [],
  );

  if (!loading && session) return <Redirect href="/" />;

  // Same rule as the website: 5 quick taps on the brand logo or the Founder
  // photo (within 2.5s of each other) opens Admin login. No hints, no counts.
  const onSecretTap = () => {
    const state = taps.current;
    state.count += 1;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.count = 0;
    }, 2500);
    if (state.count >= 5) {
      state.count = 0;
      if (state.timer) clearTimeout(state.timer);
      router.push('/admin-login');
    }
  };

  const selectRole = (next: Role) => setRole((prev) => (prev === next ? null : next));

  const openLink = (url: string) => {
    Linking.openURL(url).catch(() => {
      Linking.openURL(WEBSITE_URL).catch(() => undefined);
    });
  };

  const roleLabel = role === 'recruiter' ? 'Recruiter' : 'Job Seeker';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Brand card — logo is a secret tap target */}
        <View style={styles.brandCard}>
          <TouchableOpacity
            onPress={onSecretTap}
            activeOpacity={0.85}
            accessibilityLabel="Pharma Jobs Sales"
          >
            <Image source={brandLogo} style={styles.brandLogo} />
          </TouchableOpacity>
          <View style={styles.brandText}>
            <Text style={styles.brandTitle}>Pharma Jobs Sales</Text>
            <Text style={styles.brandSubtitle}>The MR to NSM Jobs Network</Text>
            <View style={styles.badgeRow}>
              <View style={styles.verifiedBadge}>
                <Text style={styles.verifiedText}>VERIFIED</Text>
              </View>
              <View style={styles.sinceBadge}>
                <Text style={styles.sinceText}>SINCE 2026</Text>
              </View>
            </View>
          </View>
        </View>

        <Text style={styles.continueAs}>CONTINUE AS</Text>

        <TouchableOpacity
          style={[styles.roleCard, role === 'seeker' && styles.roleCardActive]}
          onPress={() => selectRole('seeker')}
          activeOpacity={0.85}
        >
          <View style={[styles.roleIcon, role === 'seeker' && styles.roleIconActive]}>
            <Text style={styles.roleIconText}>👤</Text>
          </View>
          <View style={styles.roleBody}>
            <Text style={[styles.roleTitle, role === 'seeker' && styles.roleTitleActive]}>
              I am Job seeker
            </Text>
            <Text style={[styles.roleSub, role === 'seeker' && styles.roleSubActive]}>
              MR, ASM, RSM, ZSM, NSM
            </Text>
          </View>
          <Text style={[styles.roleChevron, role === 'seeker' && styles.roleCheck]}>
            {role === 'seeker' ? '✓' : '›'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.roleCard, role === 'recruiter' && styles.roleCardActive]}
          onPress={() => selectRole('recruiter')}
          activeOpacity={0.85}
        >
          <View style={[styles.roleIcon, role === 'recruiter' && styles.roleIconActive]}>
            <Text style={styles.roleIconText}>🏢</Text>
          </View>
          <View style={styles.roleBody}>
            <Text style={[styles.roleTitle, role === 'recruiter' && styles.roleTitleActive]}>
              I am a Recruiter
            </Text>
            <Text style={[styles.roleSub, role === 'recruiter' && styles.roleSubActive]}>
              No plan needed
            </Text>
          </View>
          <Text style={[styles.roleChevron, role === 'recruiter' && styles.roleCheck]}>
            {role === 'recruiter' ? '✓' : '›'}
          </Text>
        </TouchableOpacity>

        {/* Fixed slot: Login / Register appears only after a role is chosen */}
        <View style={styles.loginSlot}>
          {role ? (
            <TouchableOpacity
              style={styles.loginBtn}
              onPress={() => router.push({ pathname: '/sign-in', params: { role } })}
              activeOpacity={0.85}
            >
              <Text style={styles.loginBtnText}>🔐 {roleLabel} Login / Register ›</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <View style={styles.dividerDot} />
          <View style={styles.dividerLine} />
        </View>

        {/* Founder card — photo is a secret tap target too */}
        <View style={styles.founderCard}>
          <TouchableOpacity
            onPress={onSecretTap}
            activeOpacity={0.85}
            accessibilityLabel="M Divakar Reddy — Founder"
          >
            <Image source={founderPhoto} style={styles.founderPhoto} />
          </TouchableOpacity>
          <View style={styles.founderBody}>
            <Text style={styles.founderName}>M Divakar Reddy ✓</Text>
            <Text style={styles.founderRole} numberOfLines={1}>
              Managed by • App Founder — Pharma Jobs Sales
            </Text>
            <Text style={styles.founderBio} numberOfLines={2}>
              9+ Years Pharma Experience • Ex-Employee (Business Development Manager), Wallace
              Pharmaceuticals Pvt. Ltd.
            </Text>
          </View>
        </View>

        <Text style={styles.stayLoggedIn}>
          🛡 Stay logged in until logout • Email login
        </Text>

        <View style={styles.linksRow}>
          <TouchableOpacity onPress={() => openLink(PRIVACY_POLICY_URL)}>
            <Text style={styles.link}>Privacy Policy</Text>
          </TouchableOpacity>
          <Text style={styles.linkDot}>•</Text>
          <TouchableOpacity onPress={() => openLink(PRIVACY_POLICY_URL)}>
            <Text style={styles.link}>Terms &amp; Privacy</Text>
          </TouchableOpacity>
          <Text style={styles.linkDot}>•</Text>
          <TouchableOpacity onPress={() => openLink(WEBSITE_URL)}>
            <Text style={styles.link}>Contact Support</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.footer}>
          © 2026 Pharma Jobs Sales • Since 2026 • Managed by M Divakar Reddy
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  scroll: { padding: 18, paddingBottom: 30 },
  brandCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  brandLogo: { width: 68, height: 68, borderRadius: 16 },
  brandText: { flex: 1 },
  brandTitle: { fontSize: 22, fontWeight: '900', color: colors.text, letterSpacing: 0.2 },
  brandSubtitle: { marginTop: 3, fontSize: 11, fontWeight: '800', color: colors.primary, letterSpacing: 0.3 },
  badgeRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  verifiedBadge: { backgroundColor: '#10B981', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  verifiedText: { color: colors.white, fontSize: 9.5, fontWeight: '900' },
  sinceBadge: { backgroundColor: '#FEF3C7', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  sinceText: { color: '#92400E', fontSize: 9.5, fontWeight: '900' },
  continueAs: {
    marginTop: 22,
    marginBottom: 12,
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '900',
    color: '#BBD9F2',
    letterSpacing: 1.2,
  },
  roleCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.45)',
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  roleCardActive: {
    backgroundColor: colors.primary,
    borderColor: colors.white,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  roleIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleIconActive: { backgroundColor: 'rgba(255,255,255,0.22)' },
  roleIconText: { fontSize: 19 },
  roleBody: { flex: 1 },
  roleTitle: { fontSize: 14.5, fontWeight: '900', color: colors.text },
  roleTitleActive: { color: colors.white },
  roleSub: { marginTop: 2, fontSize: 10.5, fontWeight: '800', color: colors.primary, letterSpacing: 0.5 },
  roleSubActive: { color: '#BBD9F2' },
  roleChevron: { fontSize: 20, fontWeight: '900', color: '#94A3B8' },
  roleCheck: {
    color: colors.primary,
    backgroundColor: colors.white,
    width: 26,
    height: 26,
    borderRadius: 13,
    overflow: 'hidden',
    textAlign: 'center',
    lineHeight: 26,
    fontSize: 14,
  },
  loginSlot: { minHeight: 52, marginTop: 2 },
  loginBtn: {
    backgroundColor: '#0F172A',
    borderRadius: radius.xl,
    paddingVertical: 15,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  loginBtnText: { color: colors.white, fontSize: 14.5, fontWeight: '900' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 18 },
  dividerLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.3)' },
  dividerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7DB7E8' },
  founderCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  founderPhoto: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.white,
  },
  founderBody: { flex: 1 },
  founderName: { fontSize: 13, fontWeight: '900', color: colors.text },
  founderRole: { marginTop: 2, fontSize: 9.5, fontWeight: '800', color: colors.primary },
  founderBio: { marginTop: 2, fontSize: 9.5, color: '#475569', lineHeight: 13 },
  stayLoggedIn: {
    marginTop: 14,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#BBD9F2',
  },
  linksRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  link: { fontSize: 12, fontWeight: '900', color: '#BBD9F2' },
  linkDot: { color: '#7DB7E8', fontSize: 12, fontWeight: '900' },
  footer: {
    marginTop: 14,
    textAlign: 'center',
    fontSize: 10.5,
    fontWeight: '700',
    color: '#93C5FD',
  },
});
