import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import { useJobs } from '@/context/jobs';
import { readMemberCache, writeMemberCache } from '@/lib/memberCache';
import { supabase } from '@/lib/supabase';
import { BannerAd } from '@/components/BannerAd';
import { colors } from '@/lib/theme';

const brandLogo = require('@/assets/images/icon.png');

type PendingRow = {
  id: string;
  company?: string;
  title?: string;
  hq?: string;
  verified?: boolean;
  posted?: string;
  submittedAt?: string;
};

type ContactRow = {
  record_id: string;
  candidate_code: string;
  request_status: 'pending' | 'approved' | 'rejected';
  requested_at: string;
};

type ProfileRow = { mobile?: string; email?: string; name?: string; role?: string };

const digitsOf = (value?: string) => (value ?? '').replace(/[^0-9]/g, '').slice(-10);

export default function RecruitersScreen() {
  const { session, signOut, role } = useAuth();
  const { jobs } = useJobs();

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [candidatesCount, setCandidatesCount] = useState<number | null>(null);
  const [myPending, setMyPending] = useState<PendingRow[] | null>(null);
  const [contactRequests, setContactRequests] = useState<ContactRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showAllVacancies, setShowAllVacancies] = useState(false);

  const mineMobile = digitsOf(profile?.mobile);
  const mineEmail = (profile?.email ?? '').toLowerCase().trim();

  /** Last rendered snapshot, restored before the network is consulted so the
   *  dashboard never sits on "Loading recruiter dashboard…". */
  type HomeSnapshot = {
    profile: ProfileRow;
    candidatesCount: number;
    pending: PendingRow[];
    requests: ContactRow[];
  };

  const load = useCallback(async () => {
    setFailed(false);
    const uid = session?.user.id;
    void readMemberCache<HomeSnapshot>(uid, 'recruiter_home').then((snap) => {
      if (!snap) return;
      setProfile(snap.profile ?? {});
      if (typeof snap.candidatesCount === 'number') setCandidatesCount(snap.candidatesCount);
      if (Array.isArray(snap.pending)) setMyPending(snap.pending);
      if (Array.isArray(snap.requests)) setContactRequests(snap.requests);
    });
    // All panels load in parallel; Promise.allSettled means one slow or failing
    // query can never leave this dashboard hanging on a spinner.
    const [profiles, cands, pending, requests] = await Promise.allSettled([
      supabase.rpc('list_auth_profiles_for_current_user'),
      supabase.rpc('list_anonymous_candidate_profiles'),
      supabase.rpc('list_app_sync_records', { p_collection_key: 'pending_jobs' }),
      supabase.rpc('list_recruiter_contact_requests'),
    ]);
    const rows = (r: PromiseSettledResult<unknown>, key = 'data') =>
      r.status === 'fulfilled' ? ((r.value as Record<string, unknown>)[key] as unknown[]) : undefined;

    const profileRows = rows(profiles);
    setProfile(
      Array.isArray(profileRows) && profileRows.length > 0 ? (profileRows[0] as ProfileRow) : {},
    );

    const candRows = rows(cands);
    setCandidatesCount(Array.isArray(candRows) ? candRows.length : 0);

    const pendingRows = rows(pending);
    setMyPending(
      Array.isArray(pendingRows)
        ? (pendingRows as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
            ...(r.payload as object),
            id: r.record_id,
          }))
        : [],
    );

    const reqRows = rows(requests);
    setContactRequests(
      Array.isArray(reqRows)
        ? (reqRows as Record<string, unknown>[]).map((r) => ({
            record_id: String(r.record_id ?? ''),
            candidate_code: String(r.candidate_code ?? ''),
            request_status: (['pending', 'approved', 'rejected'].includes(String(r.request_status))
              ? String(r.request_status)
              : 'pending') as ContactRow['request_status'],
            requested_at: String(r.requested_at ?? ''),
          }))
        : [],
    );

    if (profiles.status !== 'fulfilled' || cands.status !== 'fulfilled') setFailed(true);
    else {
      void writeMemberCache(uid, 'recruiter_home', {
        profile: (profileRows && profileRows.length > 0 ? profileRows[0] : {}) as ProfileRow,
        candidatesCount: Array.isArray(candRows) ? candRows.length : 0,
        pending: (Array.isArray(pendingRows)
          ? (pendingRows as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
              ...(r.payload as object),
              id: r.record_id,
            }))
          : []) as PendingRow[],
        requests: Array.isArray(reqRows)
          ? (reqRows as Record<string, unknown>[]).map((r) => ({
              record_id: String(r.record_id ?? ''),
              candidate_code: String(r.candidate_code ?? ''),
              request_status: (['pending', 'approved', 'rejected'].includes(String(r.request_status))
                ? String(r.request_status)
                : 'pending') as ContactRow['request_status'],
              requested_at: String(r.requested_at ?? ''),
            }))
          : [],
      });
    }
  }, [session?.user.id]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  // Fresh numbers every time the screen is opened (after posting a vacancy or
  // after Admin approves a request).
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

  const confirmSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your Recruiter account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void signOut()
            .then(() => router.replace('/welcome'))
            .catch(() => Alert.alert('Sign Out', 'Could not sign out. Try again.'));
        },
      },
    ]);
  };

  // The auth context already settled this member's role, so the dashboard does
  // not have to wait for its own profile RPC before it is allowed to render.
  const isRecruiter = role === 'recruiter' || profile?.role === 'recruiter';
  const loaded =
    profile !== null && candidatesCount !== null && myPending !== null && contactRequests !== null;

  // LIVE vacancies owned by this recruiter (hiring contact = their mobile/email).
  const myLiveJobs = jobs.filter((j) => {
    const jobAny = j as unknown as Record<string, unknown>;
    return (
      (mineMobile && digitsOf(String(jobAny.phone ?? '')) === mineMobile) ||
      (mineEmail && String(jobAny.email ?? '').toLowerCase().trim() === mineEmail)
    );
  });

  const approvedCount = (contactRequests ?? []).filter((r) => r.request_status === 'approved').length;
  const pendingCount = (contactRequests ?? []).filter((r) => r.request_status === 'pending').length;

  if (!loaded) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.primaryDark }]} edges={['top', 'bottom']}>
        <View style={styles.loadingWrap}>
          <Image source={brandLogo} style={styles.loadingLogo} resizeMode="contain" />
          <Text style={styles.loadingText}>
            {failed ? 'Could not reach the server.' : 'Loading recruiter dashboard…'}
          </Text>
          {failed ? (
            <TouchableOpacity style={styles.retryBtn} onPress={() => setAttempt((a) => a + 1)}>
              <Text style={styles.retryText}>↻ Try again</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  if (!isRecruiter) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <View style={styles.gate}>
          <Text style={styles.gateEmoji}>🔒</Text>
          <Text style={styles.gateTitle}>Recruiters only</Text>
          <Text style={styles.gateText}>
            This dashboard is for Recruiter accounts. As a Job Seeker you can browse vacancies and
            apply after revealing the hiring contact.
          </Text>
          <TouchableOpacity style={styles.gateBtn} onPress={() => router.replace('/')}>
            <Text style={styles.gateBtnText}>Back to Jobs</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={confirmSignOut} hitSlop={8}>
            <Text style={styles.gateLogout}>Sign out</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const pendingShown = showAllVacancies ? myPending : myPending.slice(0, 2);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      {/* HOME screen: no back button (nowhere to go back to) + Logout */}
      <View style={styles.header}>
        <Image source={brandLogo} style={styles.headerLogo} resizeMode="contain" />
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Recruiter Dashboard</Text>
          <Text style={styles.headerSub}>Pharma Jobs Sales • {profile?.name || 'Recruiter'}</Text>
        </View>
        <TouchableOpacity style={styles.logout} onPress={confirmSignOut} hitSlop={10}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
        }
      >
        <View style={styles.hero}>
          <Text style={styles.welcome}>Hire pharma field force 👋</Text>
          <Text style={styles.heroSub}>
            Post vacancies free. Admin verifies each one, then it goes LIVE to every Job Seeker.
          </Text>
          <View style={styles.ctaRow}>
            <TouchableOpacity style={styles.ctaPrimary} onPress={() => router.push('/post-vacancy')} activeOpacity={0.85}>
              <Text style={styles.ctaPrimaryText}>➕ Post Vacancy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctaGhost} onPress={() => router.push('/candidates')} activeOpacity={0.85}>
              <Text style={styles.ctaGhostText}>👥 Candidates List</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats — every tile opens its own screen */}
        <View style={styles.statsRow}>
          <StatTile
            value={candidatesCount ?? 0}
            label="Registered Candidates"
            tone="blue"
            onPress={() => router.push('/candidates')}
          />
          <StatTile
            value={myLiveJobs.length}
            label="My Live Vacancies"
            tone="green"
            onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'live' } })}
          />
          <StatTile
            value={myPending.length}
            label="Pending Approval"
            tone="amber"
            onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'pending' } })}
          />
          <StatTile
            value={contactRequests?.length ?? 0}
            label="Contact Requests"
            tone="purple"
            onPress={() => router.push('/recruiter-contact-requests')}
          />
        </View>

        {/* Contact requests summary → dedicated screen */}
        <TouchableOpacity
          style={[styles.card, styles.tapCard]}
          activeOpacity={0.85}
          onPress={() => router.push('/recruiter-contact-requests')}
        >
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>🔐 My Contact Requests</Text>
            <Text style={styles.chev}>›</Text>
          </View>
          {contactRequests && contactRequests.length > 0 ? (
            <>
              <View style={styles.statusRow}>
                <View style={[styles.statusPill, { backgroundColor: '#fef3c7' }]}>
                  <Text style={[styles.statusPillText, { color: '#92400e' }]}>{pendingCount} Pending</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: '#dcfce7' }]}>
                  <Text style={[styles.statusPillText, { color: '#14532d' }]}>{approvedCount} Approved</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: '#f1f5f9' }]}>
                  <Text style={[styles.statusPillText, { color: '#475569' }]}>
                    {(contactRequests ?? []).filter((r) => r.request_status === 'rejected').length} Rejected
                  </Text>
                </View>
              </View>
              <Text style={styles.cardBody}>
                Tap to open the full list with candidate contact details — unlocked only after Admin
                approval.
              </Text>
            </>
          ) : (
            <Text style={styles.emptyRow}>
              Request a candidate’s contact from the Candidates List — it reaches Admin for approval.
            </Text>
          )}
        </TouchableOpacity>

        {/* My vacancies preview → dedicated screen */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>📋 My Vacancies</Text>
            <TouchableOpacity
              onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'pending' } })}
              hitSlop={8}
            >
              <Text style={styles.seeAll}>🗂 Manage all ›</Text>
            </TouchableOpacity>
          </View>
          {myPending.length === 0 ? (
            <Text style={styles.emptyRow}>No vacancies submitted yet — tap “➕ Post Vacancy”.</Text>
          ) : (
            pendingShown.map((row) => {
              const live = row.verified === true || (row.posted ?? '').toLowerCase().startsWith('live');
              return (
                <View key={row.id} style={styles.vacRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.vacTitle} numberOfLines={1}>
                      {row.title ?? 'Vacancy'} • {row.company ?? ''}
                    </Text>
                    <Text style={styles.vacSub} numberOfLines={1}>
                      {row.hq ?? ''} {row.submittedAt ? `• Submitted ${row.submittedAt}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.vacBadge, { backgroundColor: live ? '#dcfce7' : '#fef3c7' }]}>
                    <Text style={[styles.vacBadgeText, { color: live ? '#14532d' : '#92400e' }]}>
                      {live ? 'LIVE' : 'PENDING'}
                    </Text>
                  </View>
                  {/* Recruiter card actions (owner fix 3): their own vacancy, so Edit and
                      Manage — never the Apply / Reveal-contact buttons a Job Seeker sees. */}
                  <TouchableOpacity
                    style={styles.vacEdit}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    testID={'edit-vacancy-' + String(row.id)}
                    onPress={() =>
                      router.push({
                        pathname: '/post-vacancy',
                        params: {
                          edit: String(row.id ?? ''),
                          collection: live ? 'jobs' : 'pending_jobs',
                          live: live ? '1' : '0',
                        },
                      })
                    }
                  >
                    <Text style={styles.vacEditText}>✏️ Edit</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
          {showAllVacancies && myPending.length > 2 ? (
            <TouchableOpacity onPress={() => setShowAllVacancies(false)} hitSlop={8}>
              <Text style={styles.seeAll}>Show less</Text>
            </TouchableOpacity>
          ) : null}
          {!showAllVacancies && myPending.length > 2 ? (
            <TouchableOpacity onPress={() => setShowAllVacancies(true)} hitSlop={8}>
              <Text style={styles.seeAll}>Show all {myPending.length} submissions</Text>
            </TouchableOpacity>
          ) : null}
          {myLiveJobs.length > 0 ? (
            <TouchableOpacity
              onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'live' } })}
              hitSlop={6}
            >
              <Text style={styles.liveNote}>
                ✅ {myLiveJobs.length} approved {myLiveJobs.length === 1 ? 'vacancy is' : 'vacancies are'} LIVE
                now • tap to open
                {contactRequests.length > 0
                  ? ` • ${contactRequests.filter((r) => r.request_status === 'pending').length} contact request(s) awaiting Admin`
                  : ''}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Quick links — every tile opens a real screen (no Plans for recruiters) */}
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/my-profile')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>🪪</Text>
            <Text style={styles.quickLabel}>My Profile</Text>
            <Text style={styles.quickSub}>Company &amp; contact details</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/legal')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>🎧</Text>
            <Text style={styles.quickLabel}>Support</Text>
            <Text style={styles.quickSub}>Raise &amp; track tickets</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/candidates')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>🔎</Text>
            <Text style={styles.quickLabel}>Candidates</Text>
            <Text style={styles.quickSub}>Anonymous talent pool</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.card, { borderColor: '#a7f3d0', backgroundColor: '#ecfdf5' }]}>
          <Text style={[styles.cardTitle, { color: '#065f46' }]}>🛡️ Candidate privacy</Text>
          <Text style={[styles.cardBody, { color: '#065f46' }]}>
            Candidate name, mobile and email stay hidden until Admin approves your contact request.
            After approval the details unlock inside My Contact Requests.
          </Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>✅ How hiring works</Text>
          <Text style={styles.cardBody}>
            {'1. Post a vacancy free — no plan needed.\n2. Admin (M Divakar Reddy) verifies it.\n3. It goes LIVE for all Job Seekers.\n4. Request a candidate’s contact — Admin approves.\n5. Call, WhatsApp or Email from My Contact Requests.'}
          </Text>
        </View>
        {/* Real AdMob banner — recruiters have no paid tier, so it always serves. */}
        <BannerAd testID="banner-recruiter-home" />
        <View style={{ height: 30 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const TONES = {
  blue: { border: '#bfdbfe', bg: '#eff6ff', fg: '#1d4ed8' },
  green: { border: '#bbf7d0', bg: '#f0fdf4', fg: '#15803d' },
  amber: { border: '#fde68a', bg: '#fffbeb', fg: '#b45309' },
  purple: { border: '#e9d5ff', bg: '#faf5ff', fg: '#7e22ce' },
} as const;

function StatTile({
  value,
  label,
  tone,
  onPress,
}: {
  value: number;
  label: string;
  tone: keyof typeof TONES;
  onPress: () => void;
}) {
  const t = TONES[tone];
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      style={[styles.stat, { borderColor: t.border, backgroundColor: t.bg }]}
    >
      <Text style={[styles.statValue, { color: t.fg }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statGo, { color: t.fg }]}>Open ›</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingLogo: { width: 64, height: 64, borderRadius: 14, backgroundColor: '#fff' },
  loadingText: { color: '#fff', fontWeight: '800', fontSize: 14, textAlign: 'center' },
  retryBtn: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 24, paddingVertical: 11 },
  retryText: { color: colors.primaryDark, fontWeight: '900', fontSize: 13.5 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.primaryDark,
  },
  headerLogo: { width: 38, height: 38, borderRadius: 9, backgroundColor: '#fff' },
  headerTitle: { fontSize: 16, fontWeight: '900', color: '#fff' },
  headerSub: { fontSize: 10.5, fontWeight: '700', color: 'rgba(255,255,255,0.75)' },
  logout: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  logoutText: { color: '#fff', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  body: { padding: 14, gap: 12 },
  hero: { backgroundColor: colors.primaryDark, borderRadius: 16, padding: 16, gap: 6 },
  welcome: { color: '#fff', fontSize: 18, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  ctaRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  ctaPrimary: { flex: 1, backgroundColor: '#fff', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  ctaPrimaryText: { color: colors.primaryDark, fontWeight: '900', fontSize: 13.5 },
  ctaGhost: { flex: 1, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.45)', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  ctaGhostText: { color: '#fff', fontWeight: '900', fontSize: 13.5 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, flexBasis: '46%', minWidth: 150, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 22, fontWeight: '900' },
  statLabel: { fontSize: 10.5, fontWeight: '800', color: '#475569', textAlign: 'center', lineHeight: 13 },
  statGo: { fontSize: 10, fontWeight: '900', marginTop: 2 },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 8 },
  tapCard: { borderColor: '#e9d5ff' },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '900', color: '#0f172a' },
  chev: { fontSize: 20, fontWeight: '900', color: '#94a3b8', marginTop: -4 },
  seeAll: { fontSize: 12, fontWeight: '800', color: colors.primary },
  emptyRow: { fontSize: 12.5, color: '#64748b', fontWeight: '600', lineHeight: 18 },
  cardBody: { fontSize: 12.5, color: '#475569', fontWeight: '600', lineHeight: 19 },
  statusRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillText: { fontSize: 10.5, fontWeight: '900' },
  vacRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#f1f5f9' },
  vacTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  vacSub: { fontSize: 11, fontWeight: '600', color: '#64748b', marginTop: 1 },
  vacEdit: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bae6fd',
    backgroundColor: '#f0f9ff',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  vacEditText: { color: '#0369a1', fontSize: 10.5, fontWeight: '900' },
  vacBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  vacBadgeText: { fontSize: 10, fontWeight: '900' },
  liveNote: { fontSize: 12, fontWeight: '700', color: '#15803d' },
  quickRow: { flexDirection: 'row', gap: 8 },
  quick: { flex: 1, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 2 },
  quickEmoji: { fontSize: 20 },
  quickLabel: { fontSize: 12.5, fontWeight: '900', color: '#0f172a', marginTop: 2 },
  quickSub: { fontSize: 10, fontWeight: '600', color: '#64748b', lineHeight: 13 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 10 },
  gateEmoji: { fontSize: 44 },
  gateTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  gateText: { fontSize: 13.5, color: '#475569', textAlign: 'center', lineHeight: 20, fontWeight: '600' },
  gateBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 28, paddingVertical: 12, marginTop: 8 },
  gateBtnText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  gateLogout: { marginTop: 6, fontSize: 12.5, fontWeight: '800', color: '#64748b', textDecorationLine: 'underline' },
});
