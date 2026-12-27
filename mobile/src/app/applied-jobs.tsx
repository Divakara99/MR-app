import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import {
  fetchServerApplications,
  loadAppliedMap,
  type ServerApplication,
} from '@/lib/applications';
import { useJobs } from '@/context/jobs';
import { colors, radius } from '@/lib/theme';

/**
 * Applied Jobs — every vacancy the seeker applied to, with the application
 * date and which channel(s) were used (WhatsApp, Email or both). Channels
 * are tracked independently, so a job can show both chips.
 *
 * Data: server list first (public.app_job_applications joined with job data,
 * survives reinstalls), falling back to the local device map + jobs context.
 */

/**
 * "27 Dec 2026, 08:30 AM" — applied date WITH exact time (12-hour), as the
 * member needs to prove when the WhatsApp / Email application was sent.
 */
const fmtDate = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const parts = new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const hour = parts.find((x) => x.type === 'hour')?.value ?? '12';
  const minute = parts.find((x) => x.type === 'minute')?.value ?? '00';
  const period = (parts.find((x) => x.type === 'dayPeriod')?.value ?? 'AM')
    .toUpperCase()
    .replace(/\./g, '');
  return `${day}, ${hour.padStart(2, '0')}:${minute} ${period}`;
};

type Row = {
  jobId: string;
  title: string;
  company: string;
  hq: string;
  channels: { whatsapp?: string; email?: string };
};

export default function AppliedJobsScreen() {
  const router = useRouter();
  const { jobs } = useJobs();
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const server = await fetchServerApplications();
    if (server && server.length > 0) {
      setRows(
        server.map((item: ServerApplication) => ({
          jobId: item.jobId,
          title: item.title || 'Job removed',
          company: item.company,
          hq: item.hq,
          channels: item.channels,
        })),
      );
      setLoaded(true);
      return;
    }
    // Fallback: local map + job details from the loaded feed.
    const map = await loadAppliedMap();
    const byId = new Map(jobs.map((job) => [job.id, job]));
    setRows(
      Object.entries(map).map(([jobId, channels]) => {
        const job = byId.get(jobId);
        return {
          jobId,
          title: job?.title ?? 'Job removed',
          company: job?.company ?? '',
          hq: job?.hq ?? '',
          channels,
        };
      }),
    );
    setLoaded(true);
  }, [jobs]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const renderItem = ({ item }: { item: Row }) => {
    const appliedOn = fmtDate(item.channels.whatsapp ?? item.channels.email);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.8}
        onPress={() => router.push({ pathname: '/job/[id]', params: { id: item.jobId } })}
      >
        <Text style={styles.jobTitle} numberOfLines={2}>
          {item.title}
        </Text>
        {item.company ? (
          <Text style={styles.company} numberOfLines={1}>
            {item.company}
            {item.hq ? ` · ${item.hq.split(' - ')[0].trim()}` : ''}
          </Text>
        ) : null}
        {appliedOn ? (
          <Text style={styles.date}>Applied: {appliedOn}</Text>
        ) : null}
        {appliedOn ? (
          <Text style={styles.date}>Applied: {appliedOn}</Text>
        ) : null}
        <View style={styles.chips}>
          {item.channels.whatsapp ? (
            <View style={[styles.chip, styles.chipWa]}>
              <Text style={styles.chipWaText}>
                💬 WhatsApp{fmtDate(item.channels.whatsapp) ? ` · ${fmtDate(item.channels.whatsapp)}` : ''}
              </Text>
            </View>
          ) : null}
          {item.channels.email ? (
            <View style={[styles.chip, styles.chipMail]}>
              <Text style={styles.chipMailText}>
                📧 Email{fmtDate(item.channels.email) ? ` · ${fmtDate(item.channels.email)}` : ''}
              </Text>
            </View>
          ) : null}
          {!item.channels.whatsapp && !item.channels.email ? (
            <View style={styles.chip}>
              <Text style={styles.chipPlain}>✓ Applied (before channel tracking)</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.openHint}>Tap to open job details ›</Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={styles.back} onPress={() => router.back()}>
          ‹
        </Text>
        <Text style={styles.title}>Applied Jobs</Text>
        <View style={styles.spacer} />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(item) => item.jobId}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          loaded ? (
            <EmptyState
              emoji="📨"
              title="No applications yet"
              message="Open any vacancy and Apply Now — your WhatsApp and Email applications will be listed here with their dates."
              actionLabel="Browse Jobs"
              onAction={() => router.push('/')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  back: { fontSize: 32, color: colors.white, fontWeight: '700', marginTop: -4, width: 40, textAlign: 'center' },
  title: { flex: 1, color: colors.white, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  spacer: { width: 40 },
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 14,
    gap: 6,
  },
  jobTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  company: { color: colors.textMuted, fontSize: 13 },
  date: { color: colors.textMuted, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.primarySoft,
  },
  chipWa: { backgroundColor: '#DCFCE7' },
  chipMail: { backgroundColor: '#DBEAFE' },
  chipWaText: { fontSize: 11, fontWeight: '700', color: '#14532D' },
  chipMailText: { fontSize: 11, fontWeight: '700', color: '#1E3A8A' },
  chipPlain: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  openHint: { fontSize: 11, fontWeight: '800', color: colors.primary, marginTop: 2 },
});
