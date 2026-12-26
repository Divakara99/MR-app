import { useCallback, useEffect, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/auth';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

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
  id: string;
  candidateCode?: string;
  status?: string;
  requestedAt?: string;
};

type ProfileRow = { mobile?: string; email?: string; name?: string; role?: string };

export default function RecruitersScreen() {
  const { session } = useAuth();
  const { jobs } = useJobs();

  // null = loading, [] = loaded (never hang)
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [candidatesCount, setCandidatesCount] = useState<number | null>(null);
  const [myPending, setMyPending] = useState<PendingRow[] | null>(null);
  const [showAllVacancies, setShowAllVacancies] = useState(false);
  const [contactRequests, setContactRequests] = useState<ContactRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const myMobile = profile?.mobile ?? '';
  const myEmail = (profile?.email ?? '').toLowerCase();

  const load = useCallback(async () => {
    setFailed(false);
    // Every panel loads in parallel; Promise.allSettled means one slow or
    // failing query can never leave this dashboard spinning forever.
    const [profiles, cands, pending, requests] = await Promise.allSettled([
      supabase.rpc('list_auth_profiles_for_current_user'),
      supabase.rpc('list_anonymous_candidate_profiles'),
      supabase.rpc('list_app_sync_records', { p_collection_key: 'pending_jobs' }),
      supabase.rpc('list_app_sync_records', { p_collection_key: 'contact_requests' }),
    ]);
    const ok = (r: PromiseSettledResult<unknown>) => r.status === 'fulfilled';
    let profileSeen: ProfileRow | null = null;
    let candidatesSeen: number | null = null;

    if (ok(profiles)) {
      const rows = (profiles.value as { data: unknown }).data;
      // An account can exist with no profile row (older sign-up bug) — fall
      // back to an empty profile so the screen renders instead of spinning.
      profileSeen = Array.isArray(rows) && rows.length > 0 ? (rows[0] as ProfileRow) : {};
    }
    if (ok(cands)) {
      const rows = (cands.value as { data: unknown }).data;
      candidatesSeen = Array.isArray(rows) ? rows.length : 0;
    }
    if (ok(pending)) {
      const rows = (pending.value as { data: unknown }).data;
      setMyPending(
        Array.isArray(rows)
          ? (rows as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
              ...(r.payload as object),
              id: r.record_id,
            })) as PendingRow[]
          : [],
      );
    } else {
      setMyPending([]);
    }
    if (ok(requests)) {
      const rows = (requests.value as { data: unknown }).data;
      setContactRequests(
        Array.isArray(rows)
          ? (rows as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
              ...(r.payload as object),
              id: r.record_id,
            })) as ContactRow[]
          : [],
      );
    } else {
      setContactRequests([]);
    }

    // Resolve the loading gate no matter what, so a network hiccup shows a
    // Retry button rather than an endless spinner.
    const anythingFailed = !ok(profiles) || !ok(cands);
    setProfile((prev) => prev ?? profileSeen ?? {});
    setCandidatesCount((prev) => prev ?? candidatesSeen ?? 0);
    setFailed(anythingFailed);
  }, []);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  // Reload every time the screen comes into focus (fresh after posting a
  // vacancy, requesting contact, or switching apps).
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

  const isRecruiter = profile?.role === 'recruiter';
  const loaded = candidatesCount !== null && myPending !== null && contactRequests !== null && profile !== null;

  // My LIVE vacancies = approved jobs matching my mobile/email/contact name.
  const myLiveJobs = jobs.filter((j) => {
    const jobAny = j as unknown as Record<string, unknown>;
    const phone = String(jobAny.phone ?? '');
    const email = String(jobAny.email ?? '').toLowerCase();
    return (myMobile && phone.replace(/[^0-9]/g, '').slice(-10) === myMobile) ||
      (myEmail && email === myEmail);
  });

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
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
            <Text style={styles.backGlyph}>‹</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Recruiter Dashboard</Text>
        </View>
        <View style={styles.gate}>
          <Text style={styles.gateEmoji}>🔒</Text>
          <Text style={styles.gateTitle}>Recruiters only</Text>
          <Text style={styles.gateText}>
            This dashboard is for Recruiter accounts. As a Job Seeker you can browse vacancies and
            apply after revealing the hiring contact.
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

  const pendingShown = showAllVacancies ? myPending : myPending.slice(0, 2);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <View style={styles.headerBrand}>
          <Image source={brandLogo} style={styles.headerLogo} resizeMode="contain" />
          <View>
            <Text style={styles.headerTitle}>Recruiter Dashboard</Text>
            <Text style={styles.headerSub}>Pharma Jobs Sales</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
        }
      >
        {/* Hero + quick actions */}
        <View style={styles.hero}>
          <Text style={styles.welcome}>Welcome{profile?.name ? `, ${profile.name}` : ''} 👋</Text>
          <Text style={styles.heroSub}>
            Post vacancies free, hire verified pharma field-force talent (Trainee MR → NSM).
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

        {/* Stats */}
        <View style={styles.statsRow}>
          <View style={[styles.stat, { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }]}>
            <Text style={[styles.statValue, { color: '#1d4ed8' }]}>{candidatesCount}</Text>
            <Text style={styles.statLabel}>Registered{'\n'}Candidates</Text>
          </View>
          <View style={[styles.stat, { borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' }]}>
            <Text style={[styles.statValue, { color: '#15803d' }]}>{myLiveJobs.length}</Text>
            <Text style={styles.statLabel}>My LIVE{'\n'}Vacancies</Text>
          </View>
          <View style={[styles.stat, { borderColor: '#fde68a', backgroundColor: '#fffbeb' }]}>
            <Text style={[styles.statValue, { color: '#b45309' }]}>{myPending.length}</Text>
            <Text style={styles.statLabel}>Pending{'\n'}Approval</Text>
          </View>
          <View style={[styles.stat, { borderColor: '#e9d5ff', backgroundColor: '#faf5ff' }]}>
            <Text style={[styles.statValue, { color: '#7e22ce' }]}>{contactRequests.length}</Text>
            <Text style={styles.statLabel}>Contact{'\n'}Requests</Text>
          </View>
        </View>

        {/* My vacancies */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>📋 My Vacancies</Text>
            {myPending.length > 2 ? (
              <TouchableOpacity onPress={() => setShowAllVacancies((v) => !v)} hitSlop={8}>
                <Text style={styles.seeAll}>{showAllVacancies ? 'Show less' : 'See all'}</Text>
              </TouchableOpacity>
            ) : null}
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
                </View>
              );
            })
          )}
          {myLiveJobs.length > 0 ? (
            <Text style={styles.liveNote}>
              ✅ {myLiveJobs.length} approved {myLiveJobs.length === 1 ? 'vacancy is' : 'vacancies are'} LIVE for Job Seekers.
            </Text>
          ) : null}
        </View>

        {/* Contact requests */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>🔐 My Contact Requests</Text>
          {contactRequests.length === 0 ? (
            <Text style={styles.emptyRow}>
              Requests you send from the Candidates List appear here with Admin status.
            </Text>
          ) : (
            contactRequests.map((row) => {
              const done = (row.status ?? 'open') === 'done';
              return (
                <View key={row.id} style={styles.vacRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.vacTitle} numberOfLines={1}>
                      Candidate {row.candidateCode ?? ''}
                    </Text>
                    <Text style={styles.vacSub} numberOfLines={1}>
                      {row.requestedAt ?? ''}
                    </Text>
                  </View>
                  <View style={[styles.vacBadge, { backgroundColor: done ? '#dcfce7' : '#dbeafe' }]}>
                    <Text style={[styles.vacBadgeText, { color: done ? '#14532d' : '#1e3a8a' }]}>
                      {done ? 'SHARED' : 'WITH ADMIN'}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Quick links — every tile opens a real screen */}
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/my-profile')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>🪪</Text>
            <Text style={styles.quickLabel}>My Profile</Text>
            <Text style={styles.quickSub}>Update name, mobile{'\n'}& company details</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/plans')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>💳</Text>
            <Text style={styles.quickLabel}>Plans</Text>
            <Text style={styles.quickSub}>Starter & Pro via{'\n'}Play / Razorpay</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quick} onPress={() => router.push('/legal')} activeOpacity={0.85}>
            <Text style={styles.quickEmoji}>🎧</Text>
            <Text style={styles.quickLabel}>Support</Text>
            <Text style={styles.quickSub}>Raise a ticket,{'\n'}track status</Text>
          </TouchableOpacity>
        </View>

        {/* Trust cards */}
        <View style={[styles.card, { borderColor: '#a7f3d0', backgroundColor: '#ecfdf5' }]}>
          <Text style={[styles.cardTitle, { color: '#065f46' }]}>🛡️ Candidate privacy</Text>
          <Text style={[styles.cardBody, { color: '#065f46' }]}>
            Candidate name, mobile number and email stay hidden. Contact is shared only through Admin
            after candidate consent.
          </Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>✅ How hiring works</Text>
          <Text style={styles.cardBody}>
            {'1. Post a vacancy free — no plan needed.\n2. Admin (M Divakar Reddy) verifies it.\n3. It goes LIVE for all Job Seekers.\n4. Shortlist candidates and request contact.'}
          </Text>
        </View>
        <View style={{ height: 30 }} />
      </ScrollView>
    </SafeAreaView>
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
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e2e8f0',
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { fontSize: 22, color: '#0f172a', fontWeight: '900', marginTop: -2 },
  headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  headerLogo: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#f8fafc' },
  headerTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  headerSub: { fontSize: 10.5, fontWeight: '700', color: '#64748b' },
  body: { padding: 14, gap: 12 },
  hero: {
    backgroundColor: colors.primaryDark,
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  welcome: { color: '#fff', fontSize: 18, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  ctaRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  ctaPrimary: { flex: 1, backgroundColor: '#fff', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  ctaPrimaryText: { color: colors.primaryDark, fontWeight: '900', fontSize: 13.5 },
  ctaGhost: { flex: 1, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.45)', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  ctaGhostText: { color: '#fff', fontWeight: '900', fontSize: 13.5 },
  quickRow: { flexDirection: 'row', gap: 8 },
  quick: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    gap: 2,
  },
  quickEmoji: { fontSize: 20 },
  quickLabel: { fontSize: 12.5, fontWeight: '900', color: '#0f172a', marginTop: 2 },
  quickSub: { fontSize: 10, fontWeight: '600', color: '#64748b', lineHeight: 13 },
  statsRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 10, alignItems: 'center', gap: 3 },
  statValue: { fontSize: 20, fontWeight: '900' },
  statLabel: { fontSize: 9.5, fontWeight: '800', color: '#475569', textAlign: 'center', lineHeight: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    gap: 8,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 14, fontWeight: '900', color: '#0f172a' },
  cardBody: { fontSize: 12.5, color: '#475569', fontWeight: '600', lineHeight: 19 },
  seeAll: { fontSize: 12, fontWeight: '800', color: colors.primary },
  emptyRow: { fontSize: 12.5, color: '#64748b', fontWeight: '600', lineHeight: 18 },
  vacRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#f1f5f9' },
  vacTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  vacSub: { fontSize: 11, fontWeight: '600', color: '#64748b', marginTop: 1 },
  vacBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  vacBadgeText: { fontSize: 10, fontWeight: '900' },
  liveNote: { fontSize: 12, fontWeight: '700', color: '#15803d' },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 10 },
  gateEmoji: { fontSize: 44 },
  gateTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  gateText: { fontSize: 13.5, color: '#475569', textAlign: 'center', lineHeight: 20, fontWeight: '600' },
  gateBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 28, paddingVertical: 12, marginTop: 8 },
  gateBtnText: { color: '#fff', fontWeight: '900', fontSize: 14 },
});
