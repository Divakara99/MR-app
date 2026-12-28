import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { loadMyTickets, statusColors, statusLabel, ticketStamp, type SupportTicket } from '@/lib/support';
import {
  APP_NAME,
  SUPPORT_EMAIL,
  email as sendEmail,
  seekerToAdminMessage,
  seekerToAdminSubject,
} from '@/lib/contact';
import { colors } from '@/lib/theme';
import { sheetBottomRoom } from '@/lib/layout';

/**
 * "My Tickets" — support ticket tracking for Job Seekers & Recruiters.
 * Reached from the Account tab card and from the recruiter dashboard.
 */

/** 'updated …' only when the ticket actually moved and the date is readable. */
const updatedOf = (ticket: SupportTicket): string => {
  const updated = ticketStamp(ticket, 'updated');
  return updated && updated !== ticketStamp(ticket, 'created') ? updated : '';
};

type FilterKey = 'all' | 'open' | 'in-progress' | 'resolved' | 'closed';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
];


export default function MyTicketsScreen() {
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [openTicket, setOpenTicket] = useState<SupportTicket | null>(null);
  // The ticket sheet is a Modal, so it does not inherit the screen's
  // SafeAreaView — without this the Android navigation bar sat on top of the
  // Reply / Raise buttons.
  const insets = useSafeAreaInsets();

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

  const mailToAdmin = (ticket: SupportTicket) =>
    sendEmail(
      SUPPORT_EMAIL,
      seekerToAdminSubject(ticket.ticketNo),
      seekerToAdminMessage({
        name: ticket.name,
        mobile: ticket.mobile,
        email: ticket.email,
        ticketNo: ticket.ticketNo,
        subject: ticket.subject,
        status: statusLabel(ticket.status),
        details: ticket.details,
        role: ticket.role,
      }),
      `Write to ${SUPPORT_EMAIL} quoting ${ticket.ticketNo ?? ''}.`,
    );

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
            <TouchableOpacity
              key={ticket.id}
              style={styles.card}
              activeOpacity={0.85}
              onPress={() => setOpenTicket(ticket)}
            >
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

              <View style={styles.openRow}>
                <Text style={styles.openText}>
                  {ticket.adminReply || ticket.reply ? 'View full status & Admin reply ›' : 'Track this ticket ›'}
                </Text>
              </View>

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
                  {ticketStamp(ticket, 'created')}
                  {updatedOf(ticket) ? ` • updated ${updatedOf(ticket)}` : ''}
                </Text>
                <TouchableOpacity onPress={() => mailToAdmin(ticket)} hitSlop={8}>
                  <Text style={styles.mailLink}>✉️ Follow up</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        })}
        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Full ticket: status, history, the Admin reply and reply actions. */}
      <Modal visible={Boolean(openTicket)} transparent animationType="slide" onRequestClose={() => setOpenTicket(null)}>
        <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setOpenTicket(null)} />
          {openTicket ? (
            <View style={[styles.sheet, { paddingBottom: sheetBottomRoom(insets.bottom, 10) }]}>
              <View style={styles.sheetHead}>
                <Text style={styles.sheetTitle}>{openTicket.ticketNo ?? openTicket.id}</Text>
                <TouchableOpacity onPress={() => setOpenTicket(null)} hitSlop={12}>
                  <Text style={styles.sheetClose}>✕</Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
                <Text style={styles.sheetSubject}>{openTicket.subject ?? 'Support request'}</Text>
                <View style={[styles.badge, { backgroundColor: statusColors(openTicket.status).bg, alignSelf: 'flex-start' }]}>
                  <Text style={[styles.badgeText, { color: statusColors(openTicket.status).fg }]}>
                    {statusLabel(openTicket.status)}
                  </Text>
                </View>

                <View style={styles.timeline}>
                  <TimelineRow
                    title="Ticket raised"
                    when={ticketStamp(openTicket, 'created')}
                    done
                  />
                  <TimelineRow
                    title={openTicket.adminReply || openTicket.reply ? 'Admin replied' : 'Waiting for Admin'}
                    when={openTicket.adminReply || openTicket.reply ? ticketStamp(openTicket, 'updated') : 'Usually within 24 hours'}
                    done={Boolean(openTicket.adminReply || openTicket.reply)}
                  />
                  <TimelineRow
                    title={openTicket.status === 'closed' || openTicket.status === 'resolved' ? 'Resolved' : 'In progress'}
                    when={openTicket.status === 'closed' || openTicket.status === 'resolved' ? ticketStamp(openTicket, 'updated') : 'Pending'}
                    done={openTicket.status === 'closed' || openTicket.status === 'resolved'}
                  />
                </View>

                {openTicket.category ? (
                  <Text style={styles.sheetMeta}>Category • {openTicket.category}</Text>
                ) : null}
                {openTicket.details ? (
                  <View style={styles.sheetBlock}>
                    <Text style={styles.sheetBlockHead}>What you reported</Text>
                    <Text style={styles.sheetBlockText}>{openTicket.details}</Text>
                  </View>
                ) : null}
                {openTicket.adminReply || openTicket.reply ? (
                  <View style={[styles.replyBox, { marginTop: 0 }]}>
                    <Text style={styles.replyHead}>👤 Admin reply</Text>
                    <Text style={styles.replyText}>{openTicket.adminReply ?? openTicket.reply}</Text>
                  </View>
                ) : (
                  <Text style={styles.pendingNote}>
                    ⏳ An Admin has been notified. Your reply goes to the support inbox (
                    {SUPPORT_EMAIL}) and the Admin's answer appears here on this ticket.
                  </Text>
                )}
              </ScrollView>
              <View style={styles.sheetFooter}>
                <TouchableOpacity
                  style={[styles.sheetBtn, { backgroundColor: colors.primary }]}
                  onPress={() =>
                    sendEmail(
                      // Must go to the Admin inbox — openTicket.email is the
                      // member's OWN address, which is why the reply landed in
                      // their own mailbox instead of reaching Admin.
                      SUPPORT_EMAIL,
                      seekerToAdminSubject(openTicket.ticketNo),
                      seekerToAdminMessage({
                        name: openTicket.name,
                        mobile: openTicket.mobile,
                        email: openTicket.email,
                        ticketNo: openTicket.ticketNo,
                        subject: openTicket.subject,
                        status: statusLabel(openTicket.status),
                        details: openTicket.details,
                        role: openTicket.role,
                      }),
                      `No mail app available. Write to ${SUPPORT_EMAIL} quoting ${openTicket.ticketNo ?? ''}.`,
                    )
                  }
                >
                  <Text style={styles.sheetBtnText}>✉️ Reply to Admin</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.sheetBtn, { backgroundColor: '#25D366' }]}
                  onPress={() => {
                    setOpenTicket(null);
                    router.push({ pathname: '/legal', params: { tab: 'support' } });
                  }}
                >
                  <Text style={styles.sheetBtnText}>➕ Raise another</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function TimelineRow({ title, when, done }: { title: string; when?: string; done: boolean }) {
  return (
    <View style={styles.tlRow}>
      <View style={[styles.tlDot, { backgroundColor: done ? '#15803d' : '#cbd5e1' }]}>
        {done ? <Text style={styles.tlCheck}>✓</Text> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.tlTitle}>{title}</Text>
        {when ? <Text style={styles.tlWhen}>{when}</Text> : null}
      </View>
    </View>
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
  openRow: { marginTop: 8 },
  openText: { color: colors.primary, fontSize: 12, fontWeight: '900' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,6,23,0.45)' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '86%',
    paddingBottom: 12,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 8,
  },
  sheetTitle: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  sheetClose: { fontSize: 16, color: '#64748b', fontWeight: '900', paddingHorizontal: 6 },
  // The sheet box is capped by maxHeight, so the list MUST be allowed to
  // shrink. With only flexGrow: 0 the options kept their natural height,
  // the sheet overflowed and its footer row was pushed below the padded
  // box — under the navigation bar. This is what the earlier paddingBottom
  // fixes could not solve.
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetBody: { paddingHorizontal: 18, gap: 10, paddingBottom: 8 },
  sheetSubject: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  sheetMeta: { fontSize: 12.5, color: '#64748b', fontWeight: '700' },
  sheetBlock: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 12, gap: 4 },
  sheetBlockHead: { fontSize: 11, fontWeight: '900', color: '#475569', letterSpacing: 0.4 },
  sheetBlockText: { fontSize: 13, color: '#0f172a', lineHeight: 19 },
  timeline: { gap: 10 },
  tlRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  tlDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  tlCheck: { color: '#fff', fontSize: 11, fontWeight: '900' },
  tlTitle: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
  tlWhen: { fontSize: 11.5, color: '#64748b', fontWeight: '600', marginTop: 1 },
  sheetFooter: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 6 },
  sheetBtn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  sheetBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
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
