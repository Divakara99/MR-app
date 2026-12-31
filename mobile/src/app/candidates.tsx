import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { markCandidateRequested, readRequestedIds } from '@/lib/contactRequests';
import { useAuth } from '@/context/auth';
import { checkIsAdmin } from '@/lib/admin';
import { supabase } from '@/lib/supabase';
import { BannerAd } from '@/components/BannerAd';
import { colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
import { SafeAreaView } from 'react-native-safe-area-context';

type CandidateProfile = {
  experienceType?: string; desiredRole?: string; qualification?: string; passingYear?: string;
  totalExperience?: string; currentCompany?: string; currentRole?: string; currentPackage?: string;
  expectedPackage?: string; state?: string; city?: string; currentHq?: string; preferredHq?: string;
  noticePeriod?: string; twoWheeler?: string; skills?: string;
};

type Candidate = { id: string; code: string; profile: CandidateProfile };

type OwnProfile = { name?: string; mobile?: string; email?: string };

const getRoleLabel = (role: string) => role || 'Role not filled';

/** TouchableOpacity that accepts an Animated style — used for the blinking chip. */
const AnimatedChip = Animated.createAnimatedComponent(TouchableOpacity);

export default function CandidatesScreen() {
  const { session } = useAuth();
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [requested, setRequested] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [role, setRole] = useState<string>('');
  const [ownProfile, setOwnProfile] = useState<OwnProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Bumped on every load / pull-to-refresh so the "Sent to Admin" chip starts
  // blinking again each time the recruiter comes back to this page (owner ask).
  const [refreshTick, setRefreshTick] = useState(0);

  const fetchAll = useCallback(async () => {
    const [rows, localRequested, profiles] = await Promise.all([
      supabase.rpc('list_anonymous_candidate_profiles'),
      readRequestedIds(),
      supabase.rpc('list_auth_profiles_for_current_user'),
    ]);
    setRequested(localRequested);
    if (Array.isArray(profiles.data) && profiles.data.length > 0) {
      const me = profiles.data[0] as { role: string; name?: string; mobile?: string; email?: string };
      setRole(me.role ?? '');
      setOwnProfile({ name: me.name, mobile: me.mobile, email: me.email });
    }
    if (session?.user.id) {
      try {
        setIsAdmin(await checkIsAdmin(session.user.id));
      } catch {
        setIsAdmin(false); // offline — the Recruiter role gate still applies
      }
    }
    if (!rows.error && Array.isArray(rows.data)) {
      setCandidates(
        (rows.data as { candidate_id: string; candidate_code: string; profile: unknown }[]).map((r) => ({
          id: `supabase-${r.candidate_id}`,
          code: r.candidate_code,
          profile: (r.profile ?? {}) as CandidateProfile,
        })),
      );
    } else {
      setCandidates([]);
    }
    // Contact requests already sent to Admin (server, not just this device).
    const reqRows = await supabase.rpc('list_app_sync_records', {
      p_collection_key: 'contact_requests',
    });
    if (Array.isArray(reqRows.data)) {
      const serverIds = (reqRows.data as { payload: Record<string, unknown> }[])
        .map((r) => String(r.payload?.candidateId ?? ''))
        .filter(Boolean)
        .map((cid) => `supabase-${cid}`);
      if (serverIds.length > 0) {
        setRequested((prev) => Array.from(new Set([...prev, ...serverIds])));
      }
    }
  }, [session?.user.id]);

  const load = useCallback(async () => {
    try {
      await fetchAll();
    } finally {
      // Never leave the list hanging: if any step above failed, render the
      // empty state instead of an endless ActivityIndicator.
      setCandidates((prev) => prev ?? []);
      setRefreshTick((n) => n + 1);
    }
  }, [fetchAll]);

  useEffect(() => {
    void load();
  }, [load]);

  // Returning from other screens refreshes counts/requests automatically.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const allowed = isAdmin || role === 'recruiter';

  // Owner ask: once a request has gone to Admin, the green chip has to BLINK.
  // It is the only cue that the contact details are now Admin's to release, so the
  // recruiter is pulled back to tap it and read the status. It pulses continuously
  // while any request is pending, and restarts on every load / pull-to-refresh.
  const pulse = useRef(new Animated.Value(0)).current;
  const hasRequested = requested.length > 0;
  useEffect(() => {
    if (!hasRequested) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [hasRequested, refreshTick, pulse]);
  const pulseAnim = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.42] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }],
  };

  const requestContact = async (candidate: Candidate) => {
    if (requested.includes(candidate.id)) return;
    // optimistic: the chip flips before the network call returns
    setRequested([...requested, candidate.id]);
    await markCandidateRequested(candidate.id);

    // Persist to the server so Admin actually sees the request.
    try {
      const recordId = `creq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const payload = {
        id: recordId,
        candidateId: candidate.id.replace(/^supabase-/, ''),
        candidateCode: candidate.code,
        recruiterName: ownProfile?.name ?? '',
        mobile: ownProfile?.mobile ?? '',
        email: (ownProfile?.email ?? '').toLowerCase(),
        status: 'open',
        requestedAt: formatStamp(),
      };
      const { data: saved, error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'contact_requests',
        p_record_id: recordId,
        p_position: 0,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      if (saved !== true) throw new Error('The server rejected this request.');
      Alert.alert(
        'Request sent ✅',
        `Request sent to Admin M Divakar Reddy for Candidate ${candidate.code}. The contact unlocks here once Admin APPROVES the request.`,
        [
          { text: 'Keep browsing', style: 'cancel' },
          { text: 'My Contact Requests', onPress: () => router.push('/recruiter-contact-requests') },
        ],
      );
    } catch (e) {
      Alert.alert(
        'Request not synced',
        `Saved on this device, but Admin could not be notified: ${e instanceof Error ? e.message : 'please try again.'}`,
      );
    }
  };

  if (!allowed && candidates !== null) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <Header onBack={() => router.back()} />
        <View style={styles.gate}>
          <Text style={styles.gateEmoji}>🔒</Text>
          <Text style={styles.gateTitle}>Recruiters only</Text>
          <Text style={styles.gateText}>
            The Candidates List is available to registered Recruiters. Register as a Recruiter to shortlist
            anonymous pharma candidates.
          </Text>
          <TouchableOpacity
            style={styles.gateBtn}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          >
            <Text style={styles.gateBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const list = candidates ?? [];
  const freshers = list.filter((c) => c.profile.experienceType === 'fresher').length;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <Header onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{list.length}</Text>
            <Text style={styles.statLabel}>Anonymous candidates</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: '#059669' }]}>{freshers}</Text>
            <Text style={styles.statLabel}>Freshers</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: '#7c3aed' }]}>{list.length - freshers}</Text>
            <Text style={styles.statLabel}>Experienced</Text>
          </View>
        </View>

        <View style={styles.privacyNote}>
          <Text style={styles.privacyText}>
            🛡️ Contact details are shared only through Admin after the candidate gives consent. Name,
            mobile &amp; email stay hidden until Admin approves your request.
          </Text>
        </View>

        {candidates === null && <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />}
        {candidates?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>👥</Text>
            <Text style={styles.emptyTitle}>No candidate profiles yet</Text>
            <Text style={styles.emptyText}>
              Registered Job Seekers appear here automatically as soon as they join.
            </Text>
          </View>
        )}

        {list.map((c) => {
          const p = c.profile;
          const fresher = p.experienceType === 'fresher';
          const isRequested = requested.includes(c.id);
          const items: { label: string; value: string }[] = [
            { label: 'Experience', value: fresher ? 'Fresher (0 years)' : p.totalExperience || 'Not filled' },
            { label: 'Current Company', value: fresher ? 'Fresher — No current company' : p.currentCompany || 'Not filled' },
            { label: 'Current Role', value: fresher ? 'Fresher' : p.currentRole || 'Not filled' },
            { label: 'Current Package', value: fresher ? 'Not applicable' : p.currentPackage || 'Not filled' },
            { label: 'Expected Package', value: p.expectedPackage || 'Not filled' },
            {
              label: 'Qualification',
              value: p.qualification
                ? fresher && p.passingYear
                  ? `${p.qualification} • ${p.passingYear}`
                  : p.qualification
                : 'Not filled',
            },
            { label: 'Current HQ', value: p.currentHq || 'Not filled' },
            { label: 'Preferred HQ', value: p.preferredHq || p.currentHq || 'Not filled' },
            { label: 'Notice / Joining', value: p.noticePeriod || 'Not filled' },
            { label: 'Two-Wheeler', value: p.twoWheeler || 'Not filled' },
          ];
          const skills = (p.skills ?? '').split(',').map((s) => s.trim()).filter(Boolean);
          return (
            <View key={c.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>👤</Text>
                </View>
                <View style={{ flex: 1 }}>
                  {/* Full candidate ID, never truncated — the tag beside it is
                      allowed to shrink instead of cutting the heading short. */}
                  <Text style={styles.code}>Candidate {c.code}</Text>
                  <Text style={styles.codeSub}>
                    {getRoleLabel(p.desiredRole ?? '')} • {p.city || 'City not filled'}
                    {p.state ? `, ${p.state}` : ''}
                  </Text>
                </View>
                <View style={[styles.typeTag, { backgroundColor: fresher ? '#dcfce7' : '#ede9fe' }]}>
                  <Text style={[styles.typeText, { color: fresher ? '#15803d' : '#6d28d9' }]}>
                    {fresher ? 'FRESHER' : p.experienceType === 'experienced' ? 'EXPERIENCED' : 'REGISTERED'}
                  </Text>
                </View>
              </View>

              <View style={styles.tagRow}>
                <View style={styles.tag}>
                  <Text style={styles.tagText}>REGISTERED JOB SEEKER</Text>
                </View>
                <View style={[styles.tag, { backgroundColor: '#f1f5f9' }]}>
                  <Text style={[styles.tagText, { color: '#475569' }]}>🙈 Name • Mobile • Email hidden</Text>
                </View>
              </View>

              <View style={styles.grid}>
                {items.map((item) => (
                  <View key={item.label} style={styles.gridItem}>
                    <Text style={styles.gridLabel}>{item.label}</Text>
                    <Text style={styles.gridValue} numberOfLines={2}>{item.value}</Text>
                  </View>
                ))}
              </View>

              {skills.length > 0 && (
                <View style={styles.skillRow}>
                  {skills.slice(0, 5).map((s) => (
                    <View key={s} style={styles.skill}>
                      <Text style={styles.skillText}>{s}</Text>
                    </View>
                  ))}
                </View>
              )}

              <AnimatedChip
                onPress={() =>
                  isRequested ? router.push('/recruiter-contact-requests') : void requestContact(c)
                }
                style={[
                  styles.requestBtn,
                  isRequested && styles.requestBtnDone,
                  // blinking while the request is with Admin
                  isRequested && pulseAnim,
                ]}
                testID={isRequested ? `contact-request-sent-${c.id}` : `contact-request-${c.id}`}
              >
                <Text style={[styles.requestText, isRequested && { color: '#fff' }]}>
                  {isRequested
                    ? '✓ Sent to Admin — tap to see status'
                    : '🔒 Request Contact via Admin'}
                </Text>
              </AnimatedChip>
            </View>
          );
        })}
        <BannerAd testID="banner-candidates" />
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} style={styles.backBtn} hitSlop={10}>
        <Text style={styles.backGlyph}>‹</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Candidates List</Text>
      <View style={styles.headerBadge}>
        <Text style={styles.headerBadgeText}>ANONYMOUS</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '900' },
  headerBadge: { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  headerBadgeText: { fontSize: 9.5, fontWeight: '900', color: '#fff', letterSpacing: 0.6 },
  body: { padding: 16, gap: 12 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  gateEmoji: { fontSize: 44 },
  gateTitle: { fontSize: 19, fontWeight: '900', color: '#0f172a' },
  gateText: { fontSize: 13.5, color: '#64748b', textAlign: 'center', lineHeight: 20, fontWeight: '600' },
  gateBtn: { marginTop: 12, backgroundColor: '#0A4D8C', borderRadius: 999, paddingHorizontal: 26, paddingVertical: 13 },
  gateBtnText: { color: '#fff', fontWeight: '900', fontSize: 14.5 },
  statsRow: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 12, alignItems: 'center' },
  statValue: { fontSize: 22, fontWeight: '900', color: '#0A4D8C' },
  statLabel: { fontSize: 10.5, fontWeight: '700', color: '#64748b', marginTop: 3, textAlign: 'center' },
  privacyNote: { backgroundColor: '#ecfdf5', borderWidth: 1.5, borderColor: '#a7f3d0', borderRadius: 12, padding: 12 },
  privacyText: { fontSize: 12.5, color: '#065f46', fontWeight: '700', lineHeight: 18 },
  empty: { alignItems: 'center', paddingVertical: 44, gap: 6 },
  emptyEmoji: { fontSize: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 19 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 18, padding: 15, gap: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#0f172a', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18 },
  code: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  codeSub: { fontSize: 12, color: '#64748b', fontWeight: '700', marginTop: 2 },
  typeTag: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, flexShrink: 0 },
  typeText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 },
  tagRow: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' },
  tag: { backgroundColor: '#e0f2fe', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  tagText: { fontSize: 9.5, fontWeight: '900', color: '#0369a1' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridItem: { width: '47%', flexGrow: 1, backgroundColor: '#f8fafc', borderRadius: 10, padding: 9 },
  gridLabel: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6, color: '#94a3b8' },
  gridValue: { fontSize: 12, fontWeight: '800', color: '#0f172a', marginTop: 3 },
  skillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  skill: { borderWidth: 1, borderColor: '#bae6fd', backgroundColor: '#f0f9ff', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  skillText: { fontSize: 10.5, fontWeight: '800', color: '#0369a1' },
  requestBtn: { backgroundColor: '#0f172a', borderRadius: 999, paddingVertical: 13, alignItems: 'center' },
  requestBtnDone: { backgroundColor: '#059669' },
  requestText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
});
