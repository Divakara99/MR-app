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
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/context/auth';
import { useJobs } from '@/context/jobs';
import {
  APP_NAME,
  APP_URL,
  bestEmail,
  bestMobile,
  call,
  email as sendEmail,
  recruiterToCandidateMessage,
  recruiterToCandidateSubject,
  whatsapp,
} from '@/lib/contact';
import { supabase } from '@/lib/supabase';
import { clearCandidateRequested } from '@/lib/contactRequests';
import { BannerAd } from '@/components/BannerAd';
import { colors } from '@/lib/theme';

/**
 * Recruiter → "Contact Requests" screen.
 *
 * Lists every candidate the recruiter asked Admin about, with the request
 * status. Contact details (name / phone / email) come from the server ONLY for
 * approved requests — the RPC returns `contact = null` while a request is
 * pending or rejected, so nothing sensitive can be revealed client-side.
 */

type Status = 'pending' | 'approved' | 'rejected';

type RequestRow = {
  record_id: string;
  candidate_id: string;
  candidate_code: string;
  request_status: Status;
  requested_at: string;
  unlocked: boolean;
  contact: {
    name?: string;
    mobile?: string;
    email?: string;
    currentRole?: string;
    company?: string;
    resume?: string;
  } | null;
  recruiter_name?: string;
  profile: {
    desiredRole?: string;
    city?: string;
    state?: string;
    experienceType?: string;
    totalExperience?: string;
    qualification?: string;
    expectedPackage?: string;
    /** Fallbacks only — the RPC sends the candidate's account columns first. */
    mobile?: string;
    phone?: string;
    whatsapp?: string;
    email?: string;
  };
};

type Filter = 'all' | Status;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

const STATUS_META: Record<Status, { label: string; bg: string; fg: string; note: string }> = {
  pending: {
    label: '⏳ Pending Admin Approval',
    bg: '#fef3c7',
    fg: '#92400e',
    note: 'M Divakar Reddy reviews this request. You will get the contact details after approval.',
  },
  approved: {
    label: '✅ Approved by Admin',
    bg: '#dcfce7',
    fg: '#14532d',
    note: 'Contact details unlocked below. Please be professional — candidate feedback keeps you hired.',
  },
  rejected: {
    label: '⛔ Rejected by Admin',
    bg: '#fee2e2',
    fg: '#991b1b',
    note: 'This request was rejected. Raise a support ticket if you need it reviewed.',
  },
};

export default function RecruiterContactRequestsScreen() {
  const { session } = useAuth();
  const { jobs } = useJobs();
  const [me, setMe] = useState<{ name?: string; mobile?: string; email?: string } | null>(null);
  const [jobId, setJobId] = useState<string>('');
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [requests, own] = await Promise.all([
        supabase.rpc('list_recruiter_contact_requests'),
        supabase.rpc('list_auth_profiles_for_current_user'),
      ]);
      const data = requests.data;
      const rpcError = requests.error;
      if (Array.isArray(own.data) && own.data.length > 0) {
        setMe(own.data[0] as { name?: string; mobile?: string; email?: string });
      }
      if (rpcError) throw new Error(rpcError.message);
      const list = Array.isArray(data)
        ? (data as Record<string, unknown>[]).map((r) => ({
            record_id: String(r.record_id ?? ''),
            candidate_id: String(r.candidate_id ?? ''),
            candidate_code: String(r.candidate_code ?? ''),
            request_status: (['pending', 'approved', 'rejected'].includes(String(r.request_status))
              ? String(r.request_status)
              : 'pending') as Status,
            requested_at: String(r.requested_at ?? ''),
            unlocked: r.unlocked === true,
            contact: (r.contact ?? null) as RequestRow['contact'],
            recruiter_name: String(r.recruiter_name ?? ''),
            profile: (r.profile ?? {}) as RequestRow['profile'],
          }))
        : [];
      setRows(list);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your contact requests.');
      setRows([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load, session?.user.id]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const counts = useMemo(
    () => ({
      all: (rows ?? []).length,
      pending: (rows ?? []).filter((r) => r.request_status === 'pending').length,
      approved: (rows ?? []).filter((r) => r.request_status === 'approved').length,
      rejected: (rows ?? []).filter((r) => r.request_status === 'rejected').length,
    }),
    [rows],
  );

  const visible = (rows ?? []).filter((r) => filter === 'all' || r.request_status === filter);

  // The recruiter's own live vacancies, so the message can name a real job.
  const myJobs = useMemo(() => {
    const mineMobile = bestMobile(me?.mobile);
    const mineEmail = (me?.email ?? '').toLowerCase().trim();
    const owned = jobs.filter((j) => {
      const raw = j as unknown as Record<string, unknown>;
      const phone = bestMobile(String(raw.phone ?? ''));
      const jobEmail = String(raw.email ?? '').toLowerCase().trim();
      return (mineMobile && phone === mineMobile) || (mineEmail && jobEmail === mineEmail);
    });
    return owned.length > 0 ? owned : jobs.slice(0, 6);
  }, [jobs, me]);

  // Default to the newest vacancy the recruiter posted; they can switch below.
  const activeJob = useMemo(
    () => myJobs.find((j) => j.id === jobId) ?? myJobs[0] ?? null,
    [myJobs, jobId],
  );

  const confirmCancel = (row: RequestRow) =>
    Alert.alert(
      'Cancel this contact request?',
      `Your request for Candidate ${row.candidate_code} will be withdrawn and Admin will no longer see it. You can send a new request any time — nothing is sent to the candidate either way.`,
      [
        { text: 'Keep request', style: 'cancel' },
        { text: 'Yes, cancel', style: 'destructive', onPress: () => void doCancel(row) },
      ],
    );

  const doCancel = async (row: RequestRow) => {
    setCancelingId(row.record_id);
    try {
      const { data, error: rpcError } = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'contact_requests',
        p_record_id: row.record_id,
      });
      if (rpcError) throw new Error(rpcError.message);
      if (data !== true) throw new Error('The server did not accept the cancellation — please try again.');
      setRows((prev) => prev?.filter((r) => r.record_id !== row.record_id) ?? []);
      // The Candidates tab keeps its own "already requested" mirror; without
      // this it would still show Requested (and block a fresh request) for a
      // request Admin can no longer see.
      if (row.candidate_id) await clearCandidateRequested(row.candidate_id);
      Alert.alert(
        'Request cancelled',
        `Your contact request for Candidate ${row.candidate_code} was withdrawn.`,
      );
    } catch (e) {
      Alert.alert('Could not cancel', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setCancelingId(null);
    }
  };

  const messageFor = (row: RequestRow) =>
    recruiterToCandidateMessage({
      candidateName: row.contact?.name,
      recruiterName: me?.name || row.recruiter_name,
      company: activeJob?.company,
      jobTitle: activeJob?.title,
      location: activeJob?.hq || activeJob?.state,
      salary: activeJob?.ctc,
      experience: activeJob?.exp,
      jobUrl: activeJob ? `${APP_URL}/job/${activeJob.id}` : APP_URL,
    });

  const dial = (row: RequestRow) =>
    call(bestMobile(row.contact?.mobile, row.profile?.mobile), 'This candidate has no saved mobile number.');

  const chat = (row: RequestRow) =>
    whatsapp(
      bestMobile(row.contact?.mobile, row.profile?.mobile),
      messageFor(row),
      'This candidate has no saved WhatsApp number.',
    );

  const mail = (row: RequestRow) =>
    sendEmail(
      bestEmail(row.contact?.email, row.profile?.email),
      recruiterToCandidateSubject({ jobTitle: activeJob?.title, company: activeJob?.company }),
      messageFor(row),
      'This candidate has no valid saved email address.',
    );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/recruiters'))} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Contact Requests</Text>
          <Text style={styles.headerSub}>Candidates you asked Admin about</Text>
        </View>
      </View>

      {myJobs.length > 0 ? (
        <View style={styles.jobPick}>
          <Text style={styles.jobPickLabel}>Vacancy to mention in your messages</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.jobPickRow}>
            {myJobs.slice(0, 8).map((j) => {
              const on = (activeJob?.id ?? '') === j.id;
              return (
                <TouchableOpacity
                  key={j.id}
                  onPress={() => setJobId(j.id)}
                  style={[styles.jobChip, on && styles.jobChipActive]}
                >
                  <Text style={[styles.jobChipText, on && styles.jobChipTextActive]} numberOfLines={1}>
                    {j.title}
                    {j.company ? ` • ${j.company}` : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <Text style={styles.jobPickHint}>
            Your message includes this job&apos;s details, the candidate&apos;s name, {APP_NAME} and the app link.
              A pending request can be withdrawn any time with Cancel below.
          </Text>
        </View>
      ) : null}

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
                {rows ? ` (${counts[f.key]})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
      >
        {rows === null && (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        )}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>Could not load requests</Text>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={onRefresh}>
              <Text style={styles.retryText}>↻ Try again</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {rows !== null && visible.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>🔐</Text>
            <Text style={styles.emptyTitle}>
              {filter === 'all' ? 'No contact requests yet' : `No ${filter} requests`}
            </Text>
            <Text style={styles.emptyText}>
              Open the Candidates List and tap “Request Contact via Admin”. Approved contacts appear
              here with Call, WhatsApp and Email buttons.
            </Text>
            <TouchableOpacity style={styles.cta} onPress={() => router.push('/candidates')}>
              <Text style={styles.ctaText}>👥 Candidates List</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {visible.map((row) => {
          const meta = STATUS_META[row.request_status];
          const contact = row.unlocked ? row.contact : null;
          const p = row.profile ?? {};
          return (
            <View key={row.record_id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>👤</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.code}>Candidate {row.candidate_code}</Text>
                  <Text style={styles.codeSub}>
                    {p.desiredRole || 'Role not filled'}
                    {p.city ? ` • ${p.city}` : ''}
                    {p.state ? `, ${p.state}` : ''}
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: meta.bg }]}>
                  <Text style={[styles.badgeText, { color: meta.fg }]}>{meta.label}</Text>
                </View>
              </View>

              {row.requested_at ? <Text style={styles.when}>Requested • {row.requested_at}</Text> : null}

              {contact ? (
                <View style={[styles.contactBox, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }]}>
                  <Text style={styles.contactHeading}>📞 Contact details (approved)</Text>
                  {contact.name ? (
                    <View style={styles.contactRow}>
                      <Text style={styles.contactLabel}>Name</Text>
                      <Text style={styles.contactValue}>{contact.name}</Text>
                    </View>
                  ) : null}
                  {contact.currentRole || contact.company ? (
                    <View style={styles.contactRow}>
                      <Text style={styles.contactLabel}>Profile</Text>
                      <Text style={styles.contactValue}>
                        {[contact.currentRole, contact.company].filter(Boolean).join(' • ')}
                      </Text>
                    </View>
                  ) : null}
                  {contact.mobile ? (
                    <View style={styles.contactRow}>
                      <Text style={styles.contactLabel}>Mobile</Text>
                      <Text style={[styles.contactValue, { fontWeight: '900' }]}>+91 {contact.mobile}</Text>
                    </View>
                  ) : null}
                  {contact.email ? (
                    <View style={styles.contactRow}>
                      <Text style={styles.contactLabel}>Email</Text>
                      <Text style={styles.contactValue}>{contact.email}</Text>
                    </View>
                  ) : null}
                  {contact.resume ? (
                    <View style={styles.contactRow}>
                      <Text style={styles.contactLabel}>Resume</Text>
                      <Text style={styles.contactValue}>{contact.resume}</Text>
                    </View>
                  ) : null}

                  <View style={styles.actionRow}>
                    {bestMobile(contact.mobile, p.mobile) ? (
                      <>
                        <TouchableOpacity style={[styles.action, { backgroundColor: colors.primary }]} onPress={() => dial(row)}>
                          <Text style={styles.actionText}>📞 Call</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.action, { backgroundColor: '#25D366' }]} onPress={() => chat(row)}>
                          <Text style={styles.actionText}>💬 WhatsApp</Text>
                        </TouchableOpacity>
                      </>
                    ) : null}
                    {bestEmail(contact.email, p.email) ? (
                      <TouchableOpacity style={[styles.action, { backgroundColor: '#475569' }]} onPress={() => mail(row)}>
                        <Text style={styles.actionText}>📧 Email</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ) : (
                <View style={styles.lockedBox}>
                  <Text style={styles.lockedGlyph}>🔒</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lockedTitle}>Contact details locked</Text>
                    <Text style={styles.lockedText}>{meta.note}</Text>
                  </View>
                </View>
              )}

              {row.request_status === 'pending' ? (
                <TouchableOpacity
                  style={[styles.cancelBtn, cancelingId === row.record_id && { opacity: 0.55 }]}
                  disabled={cancelingId === row.record_id}
                  onPress={() => confirmCancel(row)}
                >
                  <Text style={styles.cancelText}>
                    {cancelingId === row.record_id ? '⏳ Withdrawing…' : '✕ Cancel this request'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
        <BannerAd testID="banner-contact-requests" />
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
  jobPick: { paddingHorizontal: 16, paddingTop: 12, gap: 7 },
  jobPickLabel: { fontSize: 11.5, fontWeight: '900', color: '#475569', letterSpacing: 0.3 },
  jobPickRow: { gap: 7 },
  jobChip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: 230,
  },
  jobChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  jobChipText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  jobChipTextActive: { color: '#fff' },
  jobPickHint: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#fff', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#e2e8f0' },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { fontSize: 12, fontWeight: '800', color: '#475569' },
  filterTextActive: { color: '#fff' },
  body: { padding: 14, gap: 12 },
  centerBox: { paddingVertical: 40, alignItems: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#eef6ff', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 20 },
  code: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  codeSub: { fontSize: 11.5, fontWeight: '600', color: '#64748b', marginTop: 1 },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 150 },
  badgeText: { fontSize: 9.5, fontWeight: '900' },
  when: { fontSize: 11, fontWeight: '600', color: '#94a3b8' },
  contactBox: { borderRadius: 12, borderWidth: 1, padding: 12, gap: 6 },
  contactHeading: { fontSize: 12.5, fontWeight: '900', color: '#14532d', marginBottom: 2 },
  contactRow: { flexDirection: 'row', gap: 8 },
  contactLabel: { width: 62, fontSize: 11.5, fontWeight: '800', color: '#475569' },
  contactValue: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  action: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  cancelBtn: {
    alignSelf: 'flex-start',
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fff5f5',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cancelText: { color: '#b91c1c', fontSize: 12, fontWeight: '900' },
  actionText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  lockedBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: '#f8fafc', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', borderStyle: 'dashed', padding: 12 },
  lockedGlyph: { fontSize: 20 },
  lockedTitle: { fontSize: 12.5, fontWeight: '900', color: '#334155' },
  lockedText: { fontSize: 11.5, fontWeight: '600', color: '#64748b', marginTop: 2, lineHeight: 16 },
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
