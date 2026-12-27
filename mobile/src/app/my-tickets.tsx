import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SUPPORT_EMAIL, loadMyTickets, statusColors, statusLabel, type SupportTicket } from '@/lib/support';
import { colors } from '@/lib/theme';

/**
 * "My Tickets" — support ticket tracking for Job Seekers & Recruiters.
 * Reached from the Account tab card and from the recruiter dashboard.
 */

type FilterKey = 'all' | 'open' | 'in-progress' | 'resolved' | 'closed';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
];

const fmtStamp = (iso?: string): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

export default function MyTicketsScreen() {
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');

  const load = useCallback(async () => {
    try {
      const rows = await loadMyTickets();
      setTickets(rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your tickets.');
      setTickets([]);
    }
  }, []);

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

  const counts = useMemo(() => {
    const list = tickets ?? [];
    return {
      all: list.length,
      open: list.filter((t) => (t.status ?? 'open') === 'open').length,
      'in-progress': list.filter((t) => t.status === 'in-progress').length,
      resolved: list.filter((t) => t.status === 'resolved').length,
      closed: list.filter((t) => t.status === 'closed').length,
    } as Record<FilterKey, number>;
  }, [tickets]);

  const visible = (tickets ?? []).filter((t) => filter === 'all' || (t.status ?? 'open') === filter);

  const mailToAdmin = (ticket: SupportTicket) => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
      `Ticket ${ticket.ticketNo ?? ticket.id}`,
    )}&body=${encodeURIComponent(`Please update my ticket ${ticket.ticketNo ?? ''}:\n\n${ticket.subject ?? ''}\n`)}`;
    Linking.openURL(url).catch(() => Alert.alert('Email', `Write to ${SUPPORT_EMAIL} quoting ${ticket.ticketNo ?? ''}.`));
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.backBtn}
          hitSlop={10}
        >
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>My Tickets</Text>
          <Text style={styles.headerSub}>Support requests &amp; Admin replies</Text>
        </View>
        <TouchableOpacity style={styles.newBtn} onPress={() => router.push({ pathname: '/legal', params: { tab: 'support' } })}>
          <Text style={styles.newBtnText}>➕ New</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {f.label}
                {tickets ? ` (${counts[f.key]})` : ''}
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
        {tickets === null ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>Could not load tickets</Text>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={onRefresh}>
              <Text style={styles.retryText}>↻ Try again</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {tickets !== null && visible.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>🎫</Text>
            <Text style={styles.emptyTitle}>
              {filter === 'all' ? 'No tickets yet' : `No ${statusLabel(filter)} tickets`}
            </Text>
            <Text style={styles.emptyText}>
              Facing an issue with a job, payment or your account? Raise a support ticket and track the
              Admin response here.
            </Text>
            <TouchableOpacity
              style={styles.cta}
              onPress={() => router.push({ pathname: '/legal', params: { tab: 'support' } })}
            >
              <Text style={styles.ctaText}>🎧 Raise a Support Ticket</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {visible.map((ticket) => {
          const tone = statusColors(ticket.status);
          return (
            <View key={ticket.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ticketNo}>{ticket.ticketNo ?? ticket.id}</Text>
                  <Text style={styles.subject} numberOfLines={2}>{ticket.subject ?? 'Support request'}</Text>
                </View>
                <View style={[styles.badge, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.badgeText, { color: tone.fg }]}>{statusLabel(ticket.status)}</Text>
                </View>
              </View>

              {ticket.category ? <Text style={styles.meta}>Category • {ticket.category}</Text> : null}
              {ticket.details ? (
                <Text style={styles.details} numberOfLines={4}>{ticket.details}</Text>
              ) : null}

              {ticket.adminReply || ticket.reply ? (
                <View style={styles.replyBox}>
                  <Text style={styles.replyHead}>👤 Admin reply</Text>
                  <Text style={styles.replyText}>{ticket.adminReply ?? ticket.reply}</Text>
                </View>
              ) : (
                <Text style={styles.pendingNote}>⏳ Waiting for Admin response</Text>
              )}

              <View style={styles.footRow}>
                <Text style={styles.stamp}>
                  {fmtStamp(ticket.createdAt)}
                  {ticket.updatedAt && ticket.updatedAt !== ticket.createdAt ? ` • updated ${fmtStamp(ticket.updatedAt)}` : ''}
                </Text>
                <TouchableOpacity onPress={() => mailToAdmin(ticket)} hitSlop={8}>
                  <Text style={styles.mailLink}>✉️ Follow up</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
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
  newBtn: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  newBtnText: { color: colors.primaryDark, fontSize: 12, fontWeight: '900' },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e2e8f0',
  },
  filterChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { fontSize: 11.5, fontWeight: '800', color: '#475569' },
  filterTextActive: { color: '#fff' },
  body: { padding: 14, gap: 12 },
  centerBox: { paddingVertical: 40, alignItems: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 6 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  ticketNo: { fontSize: 11, fontWeight: '900', color: colors.primary, letterSpacing: 0.4 },
  subject: { fontSize: 14, fontWeight: '900', color: '#0f172a', marginTop: 2 },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  badgeText: { fontSize: 10, fontWeight: '900' },
  meta: { fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  details: { fontSize: 12.5, color: '#334155', lineHeight: 18, fontWeight: '600' },
  replyBox: { backgroundColor: '#f0fdf4', borderRadius: 10, borderWidth: 1, borderColor: '#bbf7d0', padding: 10, gap: 3 },
  replyHead: { fontSize: 11.5, fontWeight: '900', color: '#14532d' },
  replyText: { fontSize: 12.5, color: '#14532d', fontWeight: '600', lineHeight: 18 },
  pendingNote: { fontSize: 11.5, fontWeight: '800', color: '#b45309' },
  footRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  stamp: { fontSize: 10.5, fontWeight: '600', color: '#94a3b8', flexShrink: 1 },
  mailLink: { fontSize: 11.5, fontWeight: '900', color: colors.primary },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8, paddingHorizontal: 20 },
  emptyEmoji: { fontSize: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 12.5, color: '#64748b', textAlign: 'center', lineHeight: 18, fontWeight: '600' },
  cta: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 11, marginTop: 6 },
  ctaText: { color: '#fff', fontWeight: '900', fontSize: 13 },
  errorBox: { backgroundColor: '#fef2f2', borderRadius: 12, borderWidth: 1, borderColor: '#fecaca', padding: 14, gap: 6 },
  errorTitle: { fontSize: 13.5, fontWeight: '900', color: '#991b1b' },
  errorText: { fontSize: 12, color: '#7f1d1d', fontWeight: '600' },
  retryBtn: { alignSelf: 'flex-start', backgroundColor: '#991b1b', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  retryText: { color: '#fff', fontWeight: '900', fontSize: 12 },
});
