import { useCallback, useEffect, useState } from 'react';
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
import { AdminHeader } from '@/components/AdminHeader';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type PendingRow = {
  id: string;
  company?: string;
  title?: string;
  hq?: string;
  location?: string;
  postedBy?: string;
  submittedBy?: string;
  submittedByRole?: string;
  submittedAt?: string;
  [key: string]: unknown;
};

type ContactReqRow = {
  id: string;
  candidateCode?: string;
  recruiterName?: string;
  mobile?: string;
  email?: string;
  status?: string;
  requestedAt?: string;
};

export default function ApprovalsScreen() {
  const { reload } = useJobs();
  const [rows, setRows] = useState<PendingRow[] | null>(null);
  const [contactReqs, setContactReqs] = useState<ContactReqRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_app_sync_records', {
      p_collection_key: 'pending_jobs',
    });
    if (error || !Array.isArray(data)) {
      setRows([]);
      return;
    }
    setRows(
      (data as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
        ...(r.payload as object),
        id: r.record_id,
      })) as PendingRow[],
    );
    // Recruiter → Admin contact reveal requests
    const reqs = await supabase.rpc('list_app_sync_records', {
      p_collection_key: 'contact_requests',
    });
    if (!reqs.error && Array.isArray(reqs.data)) {
      setContactReqs(
        (reqs.data as { record_id: string; payload: Record<string, unknown> }[]).map((r) => ({
          ...(r.payload as object),
          id: r.record_id,
        })) as ContactReqRow[],
      );
    } else {
      setContactReqs([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const approve = (pend: PendingRow) => {
    Alert.alert(
      'Approve & Publish LIVE?',
      `Are you sure you want to approve ${pend.company ?? ''} • ${pend.title ?? ''} and make it LIVE for all Job Seekers?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Publish LIVE', onPress: () => void doApprove(pend) },
      ],
    );
  };

  const doApprove = async (pend: PendingRow) => {
    setBusyId(pend.id);
    try {
      const { submittedAt: _a, submittedBy, submittedByRole, ...rest } = pend;
      const recordId = `job-${Date.now()}`;
      const payload = {
        ...rest,
        id: recordId,
        postedBy: (pend.postedBy as string) || submittedBy || 'recruiter',
        postedByRole:
          (pend.postedByRole as string) || submittedByRole || 'recruiter',
        posted: 'Just now',
        verified: true,
        hot: true,
      };
      const upsert = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'jobs',
        p_record_id: recordId,
        p_position: 0,
        p_payload: payload,
      });
      if (upsert.error) throw new Error(upsert.error.message);
      const del = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'pending_jobs',
        p_record_id: pend.id,
      });
      if (del.error) throw new Error(del.error.message);
      setRows((prev) => prev?.filter((x) => x.id !== pend.id) ?? []);
      await reload();
      Alert.alert('Approved & LIVE ✅', `${pend.company ?? ''} • ${pend.title ?? ''} is now visible to all Job Seekers.`);
    } catch (e) {
      Alert.alert('Approval failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const markRequestDone = async (req: ContactReqRow) => {
    setBusyReqId(req.id);
    try {
      const payload = { ...req, id: req.id, status: 'done' };
      const { data: saved, error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'contact_requests',
        p_record_id: req.id,
        p_position: 0,
        p_payload: payload as unknown as Record<string, unknown>,
      });
      if (error) throw new Error(error.message);
      if (saved !== true) throw new Error('The server rejected the update.');
      setContactReqs((prev) => prev?.map((r) => (r.id === req.id ? { ...r, status: 'done' } : r)) ?? []);
      Alert.alert('Marked as shared ✅', 'The recruiter dashboard will show it as SHARED.');
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyReqId(null);
    }
  };

  const reject = (pend: PendingRow) => {
    Alert.alert(
      'Reject Vacancy?',
      `Are you sure you want to reject ${pend.company ?? ''} • ${pend.title ?? ''}? It will be removed from Pending Approvals and will not go live.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Reject Vacancy', style: 'destructive', onPress: () => void doReject(pend) },
      ],
    );
  };

  const doReject = async (pend: PendingRow) => {
    setBusyId(pend.id);
    try {
      const { error } = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'pending_jobs',
        p_record_id: pend.id,
      });
      if (error) throw new Error(error.message);
      setRows((prev) => prev?.filter((x) => x.id !== pend.id) ?? []);
      Alert.alert('Vacancy rejected', 'It will not go live.');
    } catch (e) {
      Alert.alert('Reject failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader title="Approvals" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}
      >
        <Text style={styles.intro}>
          Vacancies submitted by recruiters &amp; Job Seekers wait here until you approve them.
        </Text>
        {rows === null && <ActivityIndicator color="#0A4D8C" style={{ marginTop: 30 }} />}
        {rows?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>✅</Text>
            <Text style={styles.emptyTitle}>All caught up</Text>
            <Text style={styles.emptyText}>No vacancies are waiting for approval.</Text>
          </View>
        )}
        {contactReqs !== null && contactReqs.length > 0 ? (
          <>
            <Text style={[styles.intro, { marginTop: 4 }]}>
              🔐 Contact requests sent by Recruiters (share candidate contact only after consent):
            </Text>
            {contactReqs.map((req) => {
              const done = (req.status ?? 'open') === 'done';
              return (
                <View key={req.id} style={[styles.card, done && { opacity: 0.75 }]}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    Candidate {req.candidateCode ?? ''}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    Requested by {req.recruiterName || 'recruiter'} • {req.mobile ?? ''} {req.email ? `• ${req.email}` : ''}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {req.requestedAt ?? ''}
                  </Text>
                  <View style={styles.actions}>
                    {done ? (
                      <View style={[styles.approve, { backgroundColor: '#15803d' }]}>
                        <Text style={styles.approveText}>✓ SHARED</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.approve, busyReqId === req.id && { opacity: 0.6 }]}
                        disabled={busyReqId === req.id}
                        onPress={() => void markRequestDone(req)}
                      >
                        <Text style={styles.approveText}>Mark as shared</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        ) : null}
        {rows?.map((pend) => (
          <View key={pend.id} style={styles.card}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {pend.company ?? 'Company'} • {pend.title ?? 'Vacancy'}
            </Text>
            <Text style={styles.cardMeta} numberOfLines={1}>
              {[pend.hq, pend.location].filter(Boolean).join(' • ')}
            </Text>
            <Text style={styles.cardMeta} numberOfLines={1}>
              Submitted by {pend.submittedBy ?? pend.postedBy ?? 'member'}
              {pend.submittedByRole ? ` (${pend.submittedByRole})` : ''}
              {pend.submittedAt ? ` • ${String(pend.submittedAt).slice(0, 10)}` : ''}
            </Text>
            <View style={styles.actions}>
              <TouchableOpacity
                disabled={busyId === pend.id}
                onPress={() => approve(pend)}
                style={[styles.approve, busyId === pend.id && { opacity: 0.6 }]}
              >
                <Text style={styles.approveText}>
                  {busyId === pend.id ? 'Working…' : 'Approve & Publish LIVE'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busyId === pend.id}
                onPress={() => reject(pend)}
                style={styles.reject}
              >
                <Text style={styles.rejectText}>Reject</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 12 },
  intro: { color: '#475569', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 46, gap: 6 },
  emptyGlyph: { fontSize: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 13, color: '#64748b' },
  card: {
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 5,
  },
  cardTitle: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  cardMeta: { fontSize: 12, color: '#64748b', fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  approve: {
    flex: 1,
    backgroundColor: '#0A4D8C',
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  approveText: { color: '#fff', fontWeight: '900', fontSize: 13.5 },
  reject: {
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderWidth: 1.5,
    borderColor: '#dc2626',
    alignItems: 'center',
  },
  rejectText: { color: '#dc2626', fontWeight: '900', fontSize: 13.5 },
});
