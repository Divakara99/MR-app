import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { BannerAd } from '@/components/BannerAd';
import { colors } from '@/lib/theme';

/**
 * Recruiter → "My Vacancies" screen with two tabs:
 *   LIVE    — approved vacancies visible to Job Seekers (from the jobs feed)
 *   PENDING — submissions waiting for Admin approval (server-side, per owner)
 * Opened from the dashboard tiles (`?tab=live` / `?tab=pending`).
 */

type PendingRow = {
  id: string;
  company?: string;
  title?: string;
  hq?: string;
  state?: string;
  exp?: string;
  ctc?: string;
  division?: string;
  vacancies?: number | string;
  submittedAt?: string;
  postedBy?: string;
  submittedBy?: string;
  /** the poster's own hiring contact — always shown back to them, never locked */
  contactPerson?: string;
  phone?: string;
  email?: string;
};

type OwnProfile = { mobile?: string; email?: string; name?: string };

type TabKey = 'live' | 'pending';

const matchesMe = (value: string | undefined, mine: string) => {
  if (!value || !mine) return false;
  return String(value).toLowerCase().trim() === mine;
};

const digitsMatch = (value: string | undefined, mine: string) => {
  if (!value || !mine) return false;
  return String(value).replace(/[^0-9]/g, '').slice(-10) === mine;
};

export default function RecruiterVacanciesScreen() {
  const { session } = useAuth();
  const { jobs, loading: jobsLoading, reload } = useJobs();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<TabKey>(params.tab === 'pending' ? 'pending' : 'live');
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [pending, setPending] = useState<PendingRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState('');

  const mineMobile = (profile?.mobile ?? '').replace(/[^0-9]/g, '').slice(-10);
  const mineEmail = (profile?.email ?? '').toLowerCase().trim();

  const load = useCallback(async () => {
    const [profiles, pend] = await Promise.all([
      supabase.rpc('list_auth_profiles_for_current_user'),
      supabase.rpc('list_app_sync_records', { p_collection_key: 'pending_jobs' }),
    ]);
    if (Array.isArray(profiles.data) && profiles.data.length > 0) {
      setProfile(profiles.data[0] as OwnProfile);
    }
    setPending(
      Array.isArray(pend.data)
        ? (pend.data as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
            ...(r.payload as object),
            id: r.record_id,
          })) as PendingRow[]
        : [],
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      void reload();
    }, [load, reload]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // A vacancy belongs to this recruiter if its hiring contact is their mobile,
  // their email, or the company account email.
  const myLive = useMemo(
    () =>
      jobs.filter((j) => {
        const jobAny = j as unknown as Record<string, unknown>;
        return (
          digitsMatch(String(jobAny.phone ?? ''), mineMobile) ||
          matchesMe(String(jobAny.email ?? ''), mineEmail) ||
          matchesMe(String(jobAny.contactEmail ?? ''), mineEmail)
        );
      }),
    [jobs, mineMobile, mineEmail],
  );

  // Owner ask: a recruiter can DELETE a vacancy they posted themselves — whether
  // it is still awaiting Admin approval or already live. delete_app_sync_record honours
  // that only for the record whose mobile/phone/email is the member's own account, so no
  // one else's listing is ever reachable from this screen.
  const doDelete = async (id: string, collection: 'jobs' | 'pending_jobs') => {
    setBusyId(id);
    try {
      const { data, error } = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: collection,
        p_record_id: id,
      });
      if (error) throw error;
      if (data !== true) throw new Error('Only the member who posted a vacancy can delete it.');
      if (collection === 'pending_jobs') await load();
      else await reload();
      Alert.alert('Deleted', 'That vacancy has been removed from your list.');
    } catch (e) {
      Alert.alert('Could not delete', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId('');
    }
  };

  const askDelete = (row: { id: string; title?: string }, collection: 'jobs' | 'pending_jobs') => {
    Alert.alert(
      'Delete this vacancy?',
      collection === 'jobs'
        ? '"' + (row.title || 'This vacancy') + '" will be removed permanently and Job Seekers will stop seeing it. This cannot be undone.'
        : '"' + (row.title || 'This vacancy') + '" will be withdrawn from the approval queue. This cannot be undone.',
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void doDelete(row.id, collection) },
      ],
    );
  };

  const delBtn = (row: { id: string; title?: string }, collection: 'jobs' | 'pending_jobs', tag: string) => (
    <TouchableOpacity
      onPress={() => askDelete(row, collection)}
      disabled={busyId === row.id}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      style={styles.delBtn}
      testID={'delete-' + tag + '-' + row.id}
    >
      <Text style={styles.delText}>{busyId === row.id ? 'Deleting…' : '🗑 Delete'}</Text>
    </TouchableOpacity>
  );

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: 'live', label: '🟢 Live Vacancies', count: myLive.length },
    { key: 'pending', label: '⏳ Pending Approval', count: pending?.length ?? 0 },
  ];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/recruiters'))}
          style={styles.backBtn}
          hitSlop={10}
        >
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>My Vacancies</Text>
          <Text style={styles.headerSub}>Live listings &amp; approval status</Text>
        </View>
      </View>

      <View style={styles.tabs}>
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[styles.tab, active && styles.tabActive]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {t.label} {active ? `(${t.count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
        }
      >
        {tab === 'live' ? (
          jobsLoading && myLive.length === 0 ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={colors.primary} size="large" />
            </View>
          ) : myLive.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyEmoji}>📢</Text>
              <Text style={styles.emptyTitle}>No live vacancies yet</Text>
              <Text style={styles.emptyText}>
                Vacancies go live here after Admin (M Divakar Reddy) approves them.
              </Text>
              <TouchableOpacity style={styles.cta} onPress={() => router.push('/post-vacancy')}>
                <Text style={styles.ctaText}>➕ Post a Vacancy</Text>
              </TouchableOpacity>
            </View>
          ) : (
            myLive.map((job) => (
              <TouchableOpacity
                key={job.id}
                style={styles.card}
                activeOpacity={0.8}
                onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })}
              >
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{job.title}</Text>
                    <Text style={styles.cardSub} numberOfLines={1}>
                      {job.company}
                      {job.hq ? ` • ${job.hq}` : ''}
                      {job.state ? `, ${job.state}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.pill, { backgroundColor: '#dcfce7' }]}>
                    <Text style={[styles.pillText, { color: '#14532d' }]}>LIVE</Text>
                  </View>
                </View>
                <View style={styles.metaRow}>
                  {[job.division, job.exp, job.ctc, job.type]
                    .filter((v): v is string => Boolean(v))
                    .map((v) => (
                      <View key={v} style={styles.metaChip}>
                        <Text style={styles.metaChipText} numberOfLines={1}>{v}</Text>
                      </View>
                    ))}
                </View>
                <Text style={styles.footNote}>
                  Tap to open the live listing — its contact details stay visible to you • {job.posted || job.postedAt || ''}
                </Text>
                <View style={styles.cardFoot}>{delBtn(job as { id: string; title?: string }, 'jobs', 'live')}</View>
              </TouchableOpacity>
            ))
          )
        ) : pending === null ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        ) : pending.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>🗂️</Text>
            <Text style={styles.emptyTitle}>Nothing pending</Text>
            <Text style={styles.emptyText}>
              Every vacancy you post appears here the moment you post it, and stays here
              until Admin (M Divakar Reddy) approves it.
            </Text>
            <TouchableOpacity style={styles.cta} onPress={() => router.push('/post-vacancy')}>
              <Text style={styles.ctaText}>➕ Post a Vacancy</Text>
            </TouchableOpacity>
          </View>
        ) : (
          pending.map((row) => (
            <View key={row.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {row.title || 'Vacancy'}
                  </Text>
                  <Text style={styles.cardSub} numberOfLines={1}>
                    {row.company ?? ''}
                    {row.hq ? ` • ${row.hq}` : ''}
                    {row.state ? `, ${row.state}` : ''}
                  </Text>
                </View>
                <View style={[styles.pill, { backgroundColor: '#fef3c7' }]}>
                  <Text style={[styles.pillText, { color: '#92400e' }]}>PENDING</Text>
                </View>
              </View>
              <View style={styles.metaRow}>
                {[row.division, row.exp, row.ctc, row.vacancies ? `${row.vacancies} openings` : '']
                  .filter(Boolean)
                  .map((v) => (
                    <View key={String(v)} style={styles.metaChip}>
                      <Text style={styles.metaChipText} numberOfLines={1}>{String(v)}</Text>
                    </View>
                  ))}
              </View>
              {row.contactPerson || row.phone || row.email ? (
                <Text style={styles.contactLine} numberOfLines={2}>
                  Your hiring contact: {String(row.contactPerson ?? '—')}
                  {row.phone ? ` • ${String(row.phone)}` : ''}
                  {row.email ? ` • ${String(row.email)}` : ''}
                </Text>
              ) : null}
              <Text style={styles.footNote}>
                Submitted {row.submittedAt ?? 'recently'} • awaiting Admin verification
              </Text>
              <View style={styles.cardFoot}>{delBtn(row, 'pending_jobs', 'pending')}</View>
            </View>
          ))
        )}
        <BannerAd testID="banner-my-vacancies" />
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.primaryDark,
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { color: '#fff', fontSize: 16, fontWeight: '900' },
  headerSub: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '600' },
  tabs: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e2e8f0',
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontSize: 12.5, fontWeight: '900', color: '#475569' },
  tabTextActive: { color: '#fff' },
  body: { padding: 14, gap: 12 },
  centerBox: { paddingVertical: 40, alignItems: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  cardSub: { fontSize: 11.5, fontWeight: '600', color: '#64748b', marginTop: 1 },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  pillText: { fontSize: 9.5, fontWeight: '900' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metaChip: { backgroundColor: '#f8fafc', borderRadius: 8, borderWidth: 1, borderColor: '#eef2f7', paddingHorizontal: 8, paddingVertical: 4, maxWidth: '48%' },
  metaChipText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  footNote: { fontSize: 10.5, fontWeight: '600', color: '#94a3b8' },
  contactLine: { fontSize: 11, fontWeight: '700', color: '#0f766e' },
  cardFoot: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 2 },
  delBtn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  delText: { color: '#b91c1c', fontSize: 11, fontWeight: '900' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8, paddingHorizontal: 20 },
  emptyEmoji: { fontSize: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 12.5, color: '#64748b', textAlign: 'center', lineHeight: 18, fontWeight: '600' },
  cta: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 11, marginTop: 6 },
  ctaText: { color: '#fff', fontWeight: '900', fontSize: 13 },
});
