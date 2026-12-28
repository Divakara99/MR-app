import { useCallback, useEffect, useState } from 'react';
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
import { AdminHeader } from '@/components/AdminHeader';
import {
  SUPPORT_EMAIL,
  adminFollowupMessage,
  adminFollowupSubject,
  call as dialNumber,
  email as sendEmail,
  whatsapp as sendWhatsApp,
} from '@/lib/contact';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
import { SafeAreaView } from 'react-native-safe-area-context';


type TicketStatus = 'open' | 'in-progress' | 'resolved' | 'closed';

type TicketRow = {
  id: string;
  __pos: number;
  ticketNo?: string;
  name?: string;
  mobile?: string;
  email?: string;
  role?: string;
  category?: string;
  subject?: string;
  details?: string;
  status?: string;
  source?: string;
  createdAt?: string;
  updatedAt?: string;
  createdAtIso?: string;
  updatedAtIso?: string;
};

const STATUS_OPTIONS: { value: TicketStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in-progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const statusTone = (status?: string) =>
  status === 'open'
    ? { bg: '#fbbf24', fg: '#0f172a' }
    : status === 'in-progress'
      ? { bg: '#0284c7', fg: '#fff' }
      : status === 'resolved'
        ? { bg: '#059669', fg: '#fff' }
        : { bg: '#64748b', fg: '#fff' };

const label = (status?: string) =>
  status === 'in-progress' ? 'In Progress' : (status ?? 'unknown').charAt(0).toUpperCase() + (status ?? 'x').slice(1);

export default function SupportTicketsScreen() {
  const [rows, setRows] = useState<TicketRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_app_sync_records', {
      p_collection_key: 'support_tickets',
    });
    if (error || !Array.isArray(data)) {
      setRows([]);
      return;
    }
    setRows(
      (data as { record_id: string; record_position: number; payload: Record<string, unknown> }[]).map((r) => ({
        ...(r.payload as object),
        id: r.record_id,
        __pos: r.record_position,
      })) as TicketRow[],
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const setStatus = (ticket: TicketRow, status: TicketStatus) => {
    if (ticket.status === status) return;
    Alert.alert(
      `Mark ticket ${label(status)}?`,
      `${ticket.ticketNo ?? ''} • ${ticket.name ?? ''} — status changes to "${label(status)}".`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Update Status', onPress: () => void doSetStatus(ticket, status) },
      ],
    );
  };

  const doSetStatus = async (ticket: TicketRow, status: TicketStatus) => {
    setBusyId(ticket.id);
    try {
      const updatedAt = formatStamp();
      const updatedAtIso = new Date().toISOString();
      // Spread the stored row so fields this screen does not render (the ISO
      // timestamps above all) survive the round-trip; only the client-side
      // position marker is stripped out.
      const { __pos, ...stored } = ticket;
      void __pos;
      const payload = {
        ...stored,
        id: ticket.id,
        ticketNo: ticket.ticketNo,
        name: ticket.name,
        mobile: ticket.mobile,
        email: ticket.email,
        role: ticket.role,
        category: ticket.category,
        subject: ticket.subject,
        details: ticket.details,
        status,
        source: ticket.source,
        createdAt: ticket.createdAt,
        createdAtIso: ticket.createdAtIso,
        updatedAt,
        updatedAtIso,
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'support_tickets',
        p_record_id: ticket.id,
        p_position: ticket.__pos,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      setRows((prev) => prev?.map((t) => (t.id === ticket.id ? { ...t, status, updatedAt, updatedAtIso } : t)) ?? []);
      Alert.alert('Support ticket status updated', `${ticket.ticketNo ?? ''} → ${label(status)}`);
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const openMail = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
      Alert.alert('Email', 'No email app is available on this device.'),
    );
  };

  const counts = {
    open: (rows ?? []).filter((t) => t.status === 'open').length,
    inProgress: (rows ?? []).filter((t) => t.status === 'in-progress').length,
    resolved: (rows ?? []).filter((t) => t.status === 'resolved').length,
  };

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <AdminHeader title="Support Tickets" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>User Support Tickets ({rows?.length ?? '…'})</Text>
            <Text style={styles.intro}>
              Tickets raised by users through <Text style={styles.bold}>AI Assistant → Raise Support Ticket</Text>{' '}
              or Contact Support. Users must select a proper reason and explain the issue clearly.
            </Text>
          </View>
        </View>

        <View style={styles.countRow}>
          <View style={[styles.countChip, { backgroundColor: '#fef3c7' }]}>
            <Text style={[styles.countText, { color: '#92400e' }]}>{counts.open} Open</Text>
          </View>
          <View style={[styles.countChip, { backgroundColor: '#e0f2fe' }]}>
            <Text style={[styles.countText, { color: '#075985' }]}>{counts.inProgress} In Progress</Text>
          </View>
          <View style={[styles.countChip, { backgroundColor: '#dcfce7' }]}>
            <Text style={[styles.countText, { color: '#166534' }]}>{counts.resolved} Resolved</Text>
          </View>
          <TouchableOpacity style={styles.mailBtn} onPress={openMail}>
            <Text style={styles.mailText}>✉ {SUPPORT_EMAIL}</Text>
          </TouchableOpacity>
        </View>

        {rows === null && <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />}
        {rows?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>🎫</Text>
            <Text style={styles.emptyTitle}>No support tickets yet</Text>
            <Text style={styles.emptyText}>
              When a user raises a ticket through AI Chat, it will appear here with the proper reason and
              contact details.
            </Text>
          </View>
        )}

        {rows?.map((ticket) => {
          const tone = statusTone(ticket.status);
          return (
            <View key={ticket.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{(ticket.name ?? '?').trim().charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name}>{ticket.name ?? '—'}</Text>
                    <View style={styles.ticketNo}>
                      <Text style={styles.ticketNoText}>{ticket.ticketNo ?? '—'}</Text>
                    </View>
                    <View style={styles.roleTag}>
                      <Text style={styles.roleText}>{(ticket.role ?? 'user').toUpperCase()}</Text>
                    </View>
                    <View style={[styles.statusTag, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.statusText, { color: tone.fg }]}>{label(ticket.status).toUpperCase()}</Text>
                    </View>
                  </View>
                  <Text style={styles.meta}>+91 {ticket.mobile ?? '—'} • {ticket.email ?? '—'}</Text>
                  <Text style={styles.metaSmall}>
                    Raised: {ticket.createdAt ?? '—'} • Updated: {ticket.updatedAt ?? '—'} • Source:{' '}
                    {ticket.source === 'ai' ? 'AI Chat' : 'Contact Support'}
                  </Text>
                </View>
              </View>

              <View style={styles.detailBox}>
                <Text style={styles.detailLabel}>PROPER REASON SELECTED BY USER</Text>
                <Text style={styles.detailValue}>{ticket.category ?? '—'}</Text>
                <Text style={[styles.detailLabel, { marginTop: 8 }]}>SUBJECT</Text>
                <Text style={styles.detailValue}>{ticket.subject ?? '—'}</Text>
                <Text style={[styles.detailLabel, { marginTop: 8 }]}>DETAILS</Text>
                <Text style={styles.detailsText}>{ticket.details ?? ''}</Text>
              </View>

              {/* Direct contact with the member who raised the ticket */}
              <View style={styles.contactRow}>
                {ticket.mobile ? (
                  <>
                    <TouchableOpacity
                      style={[styles.contactBtn, { backgroundColor: colors.primary }]}
                      onPress={() =>
dialNumber(ticket.mobile)
                      }
                    >
                      <Text style={styles.contactBtnText}>📞 Call</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.contactBtn, { backgroundColor: '#25D366' }]}
                      onPress={() =>
                        sendWhatsApp(
                          ticket.mobile,
                          adminFollowupMessage({
                            name: ticket.name,
                            topic: `your support ticket ${ticket.ticketNo ?? ''}`,
                            ticketNo: ticket.ticketNo,
                          }),
                        )
                      }
                    >
                      <Text style={styles.contactBtnText}>💬 WhatsApp</Text>
                    </TouchableOpacity>
                  </>
                ) : null}
                {ticket.email ? (
                  <TouchableOpacity
                    style={[styles.contactBtn, { backgroundColor: '#475569' }]}
                    onPress={() =>
                      sendEmail(
                        ticket.email,
                        adminFollowupSubject({ topic: 'your support ticket', ticketNo: ticket.ticketNo }),
                        adminFollowupMessage({
                          name: ticket.name,
                          topic: `support ticket ${ticket.ticketNo ?? ''}`,
                          ticketNo: ticket.ticketNo,
                        }),
                      )
                    }
                  >
                    <Text style={styles.contactBtnText}>📧 Email</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={styles.statusRow}>
                {STATUS_OPTIONS.map((opt) => {
                  const active = ticket.status === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      disabled={busyId === ticket.id || active}
                      onPress={() => setStatus(ticket, opt.value)}
                      style={[styles.statusBtn, active && styles.statusBtnActive]}
                    >
                      <Text style={[styles.statusBtnText, active && styles.statusBtnTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        })}

        <Text style={styles.footer}>
          Reply from your support email {SUPPORT_EMAIL} and keep the ticket number in the subject for easy
          tracking.
        </Text>
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  contactBtn: { borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8 },
  contactBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 12 },
  headRow: { flexDirection: 'row', gap: 10 },
  title: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  intro: { fontSize: 12, lineHeight: 17, color: '#64748b', fontWeight: '600', marginTop: 4 },
  bold: { fontWeight: '900', color: '#334155' },
  countRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  countChip: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  countText: { fontSize: 11.5, fontWeight: '900' },
  mailBtn: { backgroundColor: '#0f172a', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  mailText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyGlyph: { fontSize: 38 },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 12.5, color: '#64748b', textAlign: 'center', lineHeight: 17 },
  card: { backgroundColor: '#f8fcff', borderWidth: 1.5, borderColor: '#bae6fd', borderRadius: 16, padding: 14, gap: 10 },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '900', fontSize: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  ticketNo: { backgroundColor: '#0f172a', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5 },
  ticketNoText: { color: '#fff', fontSize: 9.5, fontWeight: '900' },
  roleTag: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  roleText: { fontSize: 9, fontWeight: '900', color: '#0369a1' },
  statusTag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.4 },
  meta: { fontSize: 12, color: '#64748b', fontWeight: '700', marginTop: 3 },
  metaSmall: { fontSize: 11, color: '#94a3b8', fontWeight: '600', marginTop: 2 },
  detailBox: { backgroundColor: '#fff', borderRadius: 10, padding: 10, gap: 3 },
  detailLabel: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8, color: '#94a3b8' },
  detailValue: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  detailsText: { fontSize: 13, color: '#334155', lineHeight: 18 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusBtn: { borderWidth: 1.5, borderColor: '#e2e8f0', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  statusBtnActive: { backgroundColor: '#0284c7', borderColor: '#0284c7' },
  statusBtnText: { fontSize: 11.5, fontWeight: '900', color: '#475569' },
  statusBtnTextActive: { color: '#fff' },
  footer: { fontSize: 11.5, color: '#94a3b8', fontWeight: '600', lineHeight: 16 },
});
