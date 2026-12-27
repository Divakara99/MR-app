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
import { adminFollowupMessage, adminFollowupSubject, call as dialNumber, email as sendEmail, whatsapp as sendWhatsApp } from '@/lib/contact';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type DeletionRow = {
  id: string;
  name?: string;
  mobile?: string;
  email?: string;
  accountCreatedAt?: string;
  reasonCategory?: string;
  reasonDetails?: string;
  status?: string;
  requestedAt?: string;
  reviewedAt?: string;
};

export default function AccountRequestsScreen() {
  const [rows, setRows] = useState<DeletionRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_app_sync_records', {
      p_collection_key: 'deletion_requests',
    });
    if (error || !Array.isArray(data)) {
      setRows([]);
      return;
    }
    setRows(
      (data as { record_id: string; record_position: number; payload: Record<string, unknown> }[]).map(
        (r) => ({ ...(r.payload as object), id: r.record_id, __pos: r.record_position }),
      ) as (DeletionRow & { __pos: number })[],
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

  const pending = (rows ?? []).filter((r) => (r.status ?? 'pending') === 'pending');
  const rejected = (rows ?? []).filter((r) => r.status === 'rejected');

  const confirmApprove = (req: DeletionRow) => {
    Alert.alert(
      'Delete Job Seeker Account?',
      `Are you sure you want to permanently delete ${req.name ?? ''}'s Job Seeker account (+91 ${req.mobile ?? ''})? This cannot be undone and will free the mobile number.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Delete Account', style: 'destructive', onPress: () => void doApprove(req) },
      ],
    );
  };

  const doApprove = async (req: DeletionRow) => {
    if (!req.mobile) return;
    setBusyId(req.id);
    try {
      const { data, error } = await supabase.rpc('admin_delete_app_account_auth', {
        p_role: 'seeker',
        p_mobile: req.mobile,
      });
      if (error) throw new Error(error.message);
      if (data !== true) throw new Error('Server refused the delete (admin check failed).');
      const del = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'deletion_requests',
        p_record_id: req.id,
      });
      if (del.error) throw new Error(del.error.message);
      setRows((prev) => prev?.filter((r) => r.id !== req.id) ?? []);
      Alert.alert(
        'Account deleted',
        `Job Seeker account deleted for ${req.name ?? 'the user'}. Their Supabase login was deleted too, so mobile +91 ${req.mobile} and that email are free for a fresh registration.`,
      );
    } catch (e) {
      Alert.alert('Delete failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmReject = (req: DeletionRow) => {
    Alert.alert(
      'Reject Deletion Request?',
      `Are you sure you want to reject ${req.name ?? ''}'s account-deletion request? The account will remain active, and the user can submit a clear new reason later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Reject Request', onPress: () => void doReject(req) },
      ],
    );
  };

  const doReject = async (req: DeletionRow) => {
    setBusyId(req.id);
    try {
      const { data: list, error: listErr } = await supabase.rpc('list_app_sync_records', {
        p_collection_key: 'deletion_requests',
      });
      if (listErr) throw new Error(listErr.message);
      const record = (list as { record_id: string; record_position: number; payload: Record<string, unknown> }[] | null)?.find(
        (r) => r.record_id === req.id,
      );
      if (!record) throw new Error('Request not found — refresh and try again.');
      const payload = {
        ...record.payload,
        status: 'rejected',
        reviewedAt: new Date().toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'deletion_requests',
        p_record_id: req.id,
        p_position: record.record_position,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      setRows((prev) =>
        prev?.map((r) => (r.id === req.id ? { ...r, status: 'rejected', reviewedAt: payload.reviewedAt } : r)) ?? [],
      );
      Alert.alert('Request rejected', 'The account remains active.');
    } catch (e) {
      Alert.alert('Reject failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const callUser = (mobile?: string) => dialNumber(mobile, 'No mobile number saved for this member.');

  const waUser = (req: DeletionRow) =>
    sendWhatsApp(
      req.mobile,
      adminFollowupMessage({ name: req.name, topic: 'their account deletion request' }),
      'No mobile number saved for this member.',
    );

  const mailUser = (req: DeletionRow) =>
    sendEmail(
      req.email,
      adminFollowupSubject({ topic: 'your account deletion request' }),
      adminFollowupMessage({ name: req.name, topic: 'their account deletion request' }),
      'No email address saved for this member.',
    );

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <AdminHeader title="Account Requests" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.title}>Job Seeker Account Deletion Requests ({pending.length} pending)</Text>
        <Text style={styles.intro}>
          Job Seekers cannot delete their account directly. They raise a request from their account with a
          reason. <Text style={styles.bold}>Approve &amp; Delete</Text> only when the reason is proper;
          otherwise Reject and the account will remain active.
        </Text>

        {rows === null && <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />}
        {pending.length === 0 && rows !== null && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>🗂️</Text>
            <Text style={styles.emptyTitle}>No pending deletion requests</Text>
            <Text style={styles.emptyText}>
              When a Job Seeker raises an account-deletion request, it will appear here.
            </Text>
          </View>
        )}

        {pending.map((req) => (
          <View key={req.id} style={styles.card}>
            <View style={styles.cardTop}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(req.name ?? '?').trim().charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{req.name ?? 'Unnamed'}</Text>
                  <View style={styles.tagSeeker}>
                    <Text style={styles.tagSeekerText}>JOB SEEKER</Text>
                  </View>
                  <View style={styles.tagDeletion}>
                    <Text style={styles.tagDeletionText}>DELETION</Text>
                  </View>
                </View>
                <Text style={styles.meta}>+91 {req.mobile ?? '—'} • {req.email ?? '—'}</Text>
                <Text style={styles.metaSmall}>
                  Requested: {req.requestedAt ?? '—'}
                  {req.accountCreatedAt ? ` • joined ${String(req.accountCreatedAt).slice(0, 10)}` : ''}
                </Text>
              </View>
            </View>

            <View style={styles.reasonBox}>
              <Text style={styles.reasonLabel}>REASON GIVEN BY JOB SEEKER</Text>
              <Text style={styles.reasonCat}>{req.reasonCategory ?? '—'}</Text>
              <Text style={styles.reasonDetails}>{req.reasonDetails ?? ''}</Text>
            </View>

            <View style={styles.actions}>
              <TouchableOpacity style={styles.callBtn} onPress={() => callUser(req.mobile)}>
                <Text style={styles.callText}>📞 Call User</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.waBtn} onPress={() => waUser(req)}>
                <Text style={styles.waText}>WhatsApp</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.waBtn} onPress={() => mailUser(req)}>
                <Text style={styles.waText}>Email</Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }} />
              <TouchableOpacity
                disabled={busyId === req.id}
                onPress={() => confirmReject(req)}
                style={styles.rejectBtn}
              >
                <Text style={styles.rejectText}>Reject</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busyId === req.id}
                onPress={() => confirmApprove(req)}
                style={[styles.approveBtn, busyId === req.id && { opacity: 0.6 }]}
              >
                <Text style={styles.approveText}>
                  {busyId === req.id ? 'Working…' : 'Approve & Delete'}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.warn}>
              Approval permanently deletes this Job Seeker account and frees the mobile number.
            </Text>
          </View>
        ))}

        {rejected.length > 0 && (
          <View style={styles.rejectedBox}>
            <Text style={styles.rejectedTitle}>Rejected Requests</Text>
            {rejected.map((req) => (
              <View key={req.id} style={styles.rejectedRow}>
                <Text style={styles.rejectedName}>{req.name}</Text>
                <Text style={styles.meta}>+91 {req.mobile}</Text>
                <View style={styles.tagRejected}>
                  <Text style={styles.tagRejectedText}>REJECTED</Text>
                </View>
                <Text style={styles.rejectedReason} numberOfLines={2}>
                  {req.reasonCategory}: {req.reasonDetails}
                </Text>
              </View>
            ))}
          </View>
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 12 },
  title: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  intro: { fontSize: 12, lineHeight: 17, color: '#64748b', fontWeight: '600' },
  bold: { fontWeight: '900', color: '#334155' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyGlyph: { fontSize: 38 },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 12.5, color: '#64748b', textAlign: 'center' },
  card: { backgroundColor: '#fff7f7', borderWidth: 1.5, borderColor: '#fecaca', borderRadius: 16, padding: 14, gap: 10 },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '900', fontSize: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  tagSeeker: { backgroundColor: '#e0f2fe', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5 },
  tagSeekerText: { fontSize: 9, fontWeight: '900', color: '#0369a1' },
  tagDeletion: { backgroundColor: '#dc2626', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5 },
  tagDeletionText: { fontSize: 9, fontWeight: '900', color: '#fff' },
  meta: { fontSize: 12, color: '#64748b', fontWeight: '700', marginTop: 3 },
  metaSmall: { fontSize: 11, color: '#94a3b8', fontWeight: '600', marginTop: 2 },
  reasonBox: { backgroundColor: '#fff', borderRadius: 10, padding: 10, gap: 4 },
  reasonLabel: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8, color: '#94a3b8' },
  reasonCat: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  reasonDetails: { fontSize: 13, color: '#334155', lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  callBtn: { backgroundColor: '#059669', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  callText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  waBtn: { backgroundColor: '#25D366', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  waText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  rejectBtn: { borderWidth: 1.5, borderColor: '#fecaca', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
  rejectText: { color: '#dc2626', fontWeight: '900', fontSize: 12 },
  approveBtn: { backgroundColor: '#dc2626', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
  approveText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  warn: { fontSize: 11, color: '#dc2626', fontWeight: '700' },
  rejectedBox: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 12, gap: 8 },
  rejectedTitle: { fontSize: 13.5, fontWeight: '900', color: '#334155' },
  rejectedRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  rejectedName: { fontSize: 12.5, fontWeight: '900', color: '#0f172a' },
  tagRejected: { backgroundColor: '#e2e8f0', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5 },
  tagRejectedText: { fontSize: 9, fontWeight: '900', color: '#475569' },
  rejectedReason: { fontSize: 11.5, color: '#64748b', flex: 1, minWidth: 160 },
});
