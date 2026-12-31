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
import type { ReactNode } from 'react';
import { AdminHeader } from '@/components/AdminHeader';
import { useJobs } from '@/context/jobs';
import {
  adminFollowupMessage,
  adminFollowupSubject,
  adminToCandidateMessage,
  adminToCandidateSubject,
  adminToRecruiterMessage,
  adminToRecruiterSubject,
  bestEmail,
  bestMobile,
  call as dialNumber,
  email as sendEmail,
  whatsapp as sendWhatsApp,
} from '@/lib/contact';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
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
  candidate_id?: string;
  candidate_code?: string;
  request_status?: 'pending' | 'approved' | 'rejected';
  requested_at?: string;
  recruiter_name?: string;
  recruiter_mobile?: string;
  recruiter_email?: string;
  /** Candidate identity — the RPC only unlocks it for Admin / approved rows.
   *  mobile / whatsapp arrive server-normalised to 10 digits. */
  contact?: {
    name?: string;
    mobile?: string;
    whatsapp?: string;
    email?: string;
    currentRole?: string;
    company?: string;
    resume?: string;
  } | null;
  /** Candidate profile snapshot from the same RPC — used to make the prefilled
   *  WhatsApp / email actually useful (role, qualification, location, gender). */
  profile?: {
    gender?: string;
    qualification?: string;
    totalExperience?: string;
    currentRole?: string;
    currentCompany?: string;
    city?: string;
    state?: string;
    desiredRole?: string;
    experienceType?: string;
    passingYear?: string;
    currentPackage?: string;
    expectedPackage?: string;
    noticePeriod?: string;
    currentHq?: string;
    preferredHq?: string;
    willingToRelocate?: string;
    relocate?: string;
    twoWheeler?: string;
    license?: string;
    languages?: string;
    skills?: string;
    marital_status?: string;
    bio?: string;
    bioExp?: string;
    mobile?: string;
    phone?: string;
    whatsapp?: string;
    email?: string;
    education?: { level?: string; detail?: string; college?: string; year?: string; percentage?: string }[];
  } | null;
};

/** One safe stringifier for the free-form keys of a submitted vacancy. */
const dv = (v: unknown): string =>
  v == null ? '' : Array.isArray(v) ? v.map((x) => String(x)).join(', ') : String(v);

/** One labelled line of the collapsible candidate profile; blank values skip. */
const DetailRow = ({ label, value }: { label: string; value?: string | null }) =>
  value && String(value).trim() ? (
    <View style={dStyles.row}>
      <Text style={dStyles.label}>{label}</Text>
      <Text style={dStyles.value}>{String(value).trim()}</Text>
    </View>
  ) : null;

const DetailGroup = ({ title, rows }: { title: string; rows: ReactNode[] }) => {
  const filled = rows.filter(Boolean);
  if (filled.length === 0) return null;
  return (
    <View style={dStyles.group}>
      <Text style={dStyles.groupTitle}>{title}</Text>
      {filled}
    </View>
  );
};

/** Collapsed one-liner: the few facts that matter before opening the profile. */
const profileSummary = (p: NonNullable<ContactReqRow['profile']>): string => {
  const keys = [
    'desiredRole', 'qualification', 'totalExperience', 'currentCompany', 'currentRole', 'city',
    'state', 'expectedPackage', 'noticePeriod', 'preferredHq', 'skills', 'languages', 'gender',
    'marital_status', 'bio', 'bioExp',
  ] as const;
  const filled = keys.filter((k) => String(p[k] ?? '').trim()).length + (p.education && p.education.length > 0 ? 1 : 0);
  return [p.qualification, p.totalExperience, p.city, filled > 0 ? filled + ' details filled' : 'profile mostly empty']
    .filter(Boolean)
    .join(' • ');
};

export default function ApprovalsScreen() {
  const { reload } = useJobs();
  const [rows, setRows] = useState<PendingRow[] | null>(null);
  const [contactReqs, setContactReqs] = useState<ContactReqRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  // Which candidate profiles the admin has opened. Every saved field is
  // available here, so the decision to share is taken on real information
  // instead of a candidate code and one line of text.
  const [openProfiles, setOpenProfiles] = useState<Record<string, boolean>>({});
  // Owner ask: a pending vacancy card must be clickable, so Admin reads the
  // whole posting — description, salary, skills, hiring contact — BEFORE approving.
  const [openVac, setOpenVac] = useState<Record<string, boolean>>({});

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
    // Recruiter → Admin contact reveal requests (Admin sees every request with
    // both sides' contact details).
    const reqs = await supabase.rpc('list_recruiter_contact_requests');
    if (!reqs.error && Array.isArray(reqs.data)) {
      setContactReqs(
        (reqs.data as Record<string, unknown>[]).map((r) => ({
          id: String(r.record_id ?? ''),
          candidate_id: String(r.candidate_id ?? ''),
          candidate_code: String(r.candidate_code ?? ''),
          request_status: (['pending', 'approved', 'rejected'].includes(String(r.request_status))
            ? String(r.request_status)
            : 'pending') as ContactReqRow['request_status'],
          requested_at: String(r.requested_at ?? ''),
          recruiter_name: String(r.recruiter_name ?? ''),
          recruiter_mobile: String(r.recruiter_mobile ?? ''),
          recruiter_email: String(r.recruiter_email ?? ''),
          contact: (r.contact ?? null) as ContactReqRow['contact'],
          profile: (r.profile ?? null) as ContactReqRow['profile'],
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

  /**
   * Approve / reject a contact request. Writing the payload back through
   * upsert_app_sync_record is admin-permitted for any status; the recruiter's
   * list then unlocks (or keeps locked) the candidate contact immediately,
   * because list_recruiter_contact_requests derives it from this status.
   */
  const decideRequest = async (req: ContactReqRow, decision: 'approved' | 'rejected') => {
    setBusyReqId(req.id);
    try {
      const payload = {
        id: req.id,
        candidateId: req.candidate_id ?? '',
        candidateCode: req.candidate_code ?? '',
        recruiterName: req.recruiter_name ?? '',
        mobile: req.recruiter_mobile ?? '',
        email: req.recruiter_email ?? '',
        status: decision,
        requestedAt: req.requested_at ?? '',
        decidedAt: formatStamp(),
      };
      const { data: saved, error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'contact_requests',
        p_record_id: req.id,
        p_position: 0,
        p_payload: payload as unknown as Record<string, unknown>,
      });
      if (error) throw new Error(error.message);
      if (saved !== true) throw new Error('The server rejected the update.');
      setContactReqs((prev) =>
        prev?.map((r) => (r.id === req.id ? { ...r, request_status: decision } : r)) ?? [],
      );
      Alert.alert(
        decision === 'approved' ? 'Request approved ✅' : 'Request rejected',
        decision === 'approved'
          ? `Candidate ${req.candidate_code ?? ''} contact details are unlocked for the recruiter immediately.`
          : `Candidate ${req.candidate_code ?? ''} contact stays locked for the recruiter.`,
      );
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyReqId(null);
    }
  };

  const confirmDecision = (req: ContactReqRow, decision: 'approved' | 'rejected') => {
    Alert.alert(
      decision === 'approved' ? 'Approve contact request?' : 'Reject contact request?',
      decision === 'approved'
        ? `Candidate ${req.candidate_code ?? ''} mobile, email and name will be revealed to ${req.recruiter_name || 'the recruiter'} instantly.`
        : `The recruiter will see "Rejected by Admin" and the candidate's contact stays hidden.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: decision === 'approved' ? 'Approve' : 'Reject',
          style: decision === 'approved' ? 'default' : 'destructive',
          onPress: () => void decideRequest(req, decision),
        },
      ],
    );
  };

  // Every reach action goes through src/lib/contact.ts, so a saved number is
  // normalised (and validated) the same way in Admin, Recruiter and Seeker screens.
  const dial = (mobile?: string | null) => dialNumber(mobile, 'No valid mobile number is saved for this person.');

  const chat = (mobile: string | undefined | null, body: string) =>
    sendWhatsApp(mobile, body, 'No valid mobile number is saved for this person.');

  const write = (email: string | undefined | null, subject: string, body: string) =>
    sendEmail(email, subject, body, 'No valid email address is saved for this person.');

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
    <SafeAreaView style={styles.screen} edges={['bottom']}>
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
              🔐 Contact requests from Recruiters — approve to reveal the candidate’s contact to that
              recruiter only, or reject to keep it hidden.
            </Text>
            {contactReqs.map((req) => {
              const status = req.request_status ?? 'pending';
              // The candidate's OWN saved number / email — never the recruiter's.
              const candidateMobile = bestMobile(req.contact?.mobile, req.contact?.whatsapp);
              const candidateEmail = bestEmail(req.contact?.email);
              // One message per side, written for this decision. Pending and
              // rejected copies deliberately carry no contact details.
              const recruiterBody = adminToRecruiterMessage({
                recruiterName: req.recruiter_name,
                status,
                candidateCode: req.candidate_code,
                requestedAt: req.requested_at,
                candidate: {
                  name: req.contact?.name,
                  mobile: req.contact?.mobile,
                  whatsapp: req.contact?.whatsapp,
                  email: req.contact?.email,
                  gender: req.profile?.gender,
                  currentRole: req.profile?.currentRole,
                  company: req.profile?.currentCompany,
                  qualification: req.profile?.qualification,
                  totalExperience: req.profile?.totalExperience,
                  city: req.profile?.city,
                  state: req.profile?.state,
                },
              });
              const recruiterSubject = adminToRecruiterSubject({
                status,
                candidateCode: req.candidate_code,
              });
              const candidateBody = adminToCandidateMessage({
                candidateName: req.contact?.name,
                gender: req.profile?.gender,
                status,
                candidateCode: req.candidate_code,
                requestedAt: req.requested_at,
                recruiter: {
                  name: req.recruiter_name,
                  mobile: req.recruiter_mobile,
                  email: req.recruiter_email,
                },
              });
              const candidateSubject = adminToCandidateSubject({
                status,
                candidateCode: req.candidate_code,
              });
              const tone =
                status === 'approved'
                  ? { bg: '#dcfce7', fg: '#14532d', label: '✅ APPROVED' }
                  : status === 'rejected'
                    ? { bg: '#fee2e2', fg: '#991b1b', label: '⛔ REJECTED' }
                    : { bg: '#fef3c7', fg: '#92400e', label: '⏳ PENDING' };
              return (
                <View key={req.id} style={styles.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={styles.cardTitle}>Candidate {req.candidate_code ?? ''}</Text>
                    <View
                      style={{
                        backgroundColor: tone.bg,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        flexShrink: 0,
                      }}
                    >
                      <Text style={{ color: tone.fg, fontSize: 9.5, fontWeight: '900' }}>{tone.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    Recruiter: {req.recruiter_name || '—'}
                    {req.recruiter_mobile ? ` • +91 ${req.recruiter_mobile}` : ''}
                  </Text>
                  {req.recruiter_email ? (
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {req.recruiter_email}
                    </Text>
                  ) : null}
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    Requested {req.requested_at ?? ''}
                  </Text>
                  {req.contact?.name || candidateMobile || candidateEmail ? (
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      Candidate: {req.contact?.name ?? '—'}
                      {candidateMobile ? ` • +91 ${candidateMobile}` : ''}
                      {candidateEmail ? ` • ${candidateEmail}` : ''}
                    </Text>
                  ) : null}

                  {/* ── read the whole candidate profile before deciding ── */}
                  <TouchableOpacity
                    style={dStyles.head}
                    activeOpacity={0.75}
                    onPress={() => setOpenProfiles((prev) => ({ ...prev, [req.id]: !prev[req.id] }))}
                  >
                    <Text style={dStyles.chevron}>{openProfiles[req.id] ? '▾' : '▸'}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={dStyles.title}>👤 Candidate full details</Text>
                      <Text style={dStyles.summary} numberOfLines={1}>{profileSummary(req.profile ?? {})}</Text>
                    </View>
                    <Text style={dStyles.tap}>{openProfiles[req.id] ? 'Hide' : 'Read before deciding'}</Text>
                  </TouchableOpacity>

                  {openProfiles[req.id] ? (
                    <View style={dStyles.body}>
                      <DetailGroup
                        title="CANDIDATE"
                        rows={[
                          <DetailRow key="name" label="Name" value={req.contact?.name} />,
                          <DetailRow key="code" label="Candidate ID" value={req.candidate_code} />,
                          <DetailRow key="gender" label="Gender" value={req.profile?.gender} />,
                          <DetailRow key="marital" label="Marital status" value={req.profile?.marital_status} />,
                          <DetailRow key="mobile" label="Mobile" value={candidateMobile ?? req.profile?.mobile ?? req.profile?.phone} />,
                          <DetailRow key="email" label="Email" value={candidateEmail ?? req.profile?.email} />,
                          <DetailRow key="loc" label="Location" value={[req.profile?.city, req.profile?.state].filter(Boolean).join(', ')} />,
                        ]}
                      />
                      <DetailGroup
                        title="WHAT THEY WANT"
                        rows={[
                          <DetailRow key="desired" label="Desired role" value={req.profile?.desiredRole} />,
                          <DetailRow key="exp" label="Total experience" value={req.profile?.totalExperience} />,
                          <DetailRow key="exptype" label="Type" value={req.profile?.experienceType} />,
                          <DetailRow key="prefhq" label="Preferred HQ" value={req.profile?.preferredHq} />,
                          <DetailRow key="currhq" label="Current HQ" value={req.profile?.currentHq} />,
                          <DetailRow key="relocate" label="Willing to relocate" value={req.profile?.willingToRelocate ?? req.profile?.relocate} />,
                          <DetailRow key="expect" label="Expected package" value={req.profile?.expectedPackage} />,
                          <DetailRow key="notice" label="Notice period" value={req.profile?.noticePeriod} />,
                        ]}
                      />
                      <DetailGroup
                        title="CURRENT PROFILE"
                        rows={[
                          <DetailRow key="role" label="Current role" value={req.profile?.currentRole ?? req.contact?.currentRole} />,
                          <DetailRow key="company" label="Current company" value={req.profile?.currentCompany ?? req.contact?.company} />,
                          <DetailRow key="cpkg" label="Current package" value={req.profile?.currentPackage} />,
                          <DetailRow key="qual" label="Qualification" value={req.profile?.qualification} />,
                          <DetailRow key="year" label="Passing year" value={req.profile?.passingYear} />,
                          <DetailRow key="skills" label="Skills" value={req.profile?.skills} />,
                          <DetailRow key="langs" label="Languages" value={req.profile?.languages} />,
                          <DetailRow
                            key="vehicle"
                            label="Two-wheeler"
                            value={[req.profile?.twoWheeler, req.profile?.license ? `Licence: ${req.profile.license}` : ''].filter(Boolean).join(' • ')}
                          />,
                        ]}
                      />
                      {(req.profile?.education ?? []).length > 0 ? (
                        <View style={dStyles.group}>
                          <Text style={dStyles.groupTitle}>EDUCATION</Text>
                          {(req.profile?.education ?? []).map((e, i) => (
                            <View key={`edu-${i}`} style={dStyles.row}>
                              <Text style={dStyles.label}>{e.detail || e.level || 'Course'}</Text>
                              <Text style={dStyles.value}>
                                {[e.college, e.year, e.percentage ? `${e.percentage}%` : ''].filter(Boolean).join(' • ')}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                      <DetailGroup
                        title="THEIR OWN WORDS"
                        rows={[
                          <DetailRow key="bio" label="About" value={req.profile?.bio} />,
                          <DetailRow key="bioexp" label="Experience note" value={req.profile?.bioExp} />,
                        ]}
                      />
                      <Text style={dStyles.privacy}>
                        Approving sends this candidate&apos;s name, mobile and email to{' '}
                        {req.recruiter_name || 'the recruiter'} only. Rejecting keeps everything private.
                      </Text>
                    </View>
                  ) : null}

                  {/* Admin reaches BOTH sides. Each button names the person it
                      calls and uses that person's own saved details. */}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    <TouchableOpacity style={styles.miniBtn} onPress={() => dial(req.recruiter_mobile)}>
                      <Text style={styles.miniBtnText}>📞 Call recruiter</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.miniBtn, { backgroundColor: '#25D366' }]}
                      onPress={() => chat(req.recruiter_mobile, recruiterBody)}
                    >
                      <Text style={styles.miniBtnText}>💬 WhatsApp recruiter</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.miniBtn, { backgroundColor: '#475569' }]}
                      onPress={() => write(req.recruiter_email, recruiterSubject, recruiterBody)}
                    >
                      <Text style={styles.miniBtnText}>📧 Email recruiter</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.miniBtn, { backgroundColor: '#0f766e' }]} onPress={() => dial(candidateMobile)}>
                      <Text style={styles.miniBtnText}>📞 Call candidate</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.miniBtn, { backgroundColor: '#15803d' }]}
                      onPress={() => chat(candidateMobile, candidateBody)}
                    >
                      <Text style={styles.miniBtnText}>💬 WhatsApp candidate</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.miniBtn, { backgroundColor: '#334155' }]}
                      onPress={() => write(candidateEmail, candidateSubject, candidateBody)}
                    >
                      <Text style={styles.miniBtnText}>📧 Email candidate</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.actions}>
                    {status === 'approved' ? (
                      <View style={[styles.approve, { backgroundColor: '#15803d', opacity: 0.9 }]}>
                        <Text style={styles.approveText}>✓ Approved — contact unlocked</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={[styles.approve, busyReqId === req.id && { opacity: 0.6 }]}
                        disabled={busyReqId === req.id}
                        onPress={() => confirmDecision(req, 'approved')}
                      >
                        <Text style={styles.approveText}>Approve &amp; unlock contact</Text>
                      </TouchableOpacity>
                    )}
                    {status !== 'rejected' ? (
                      <TouchableOpacity
                        style={[styles.reject, busyReqId === req.id && { opacity: 0.6 }]}
                        disabled={busyReqId === req.id}
                        onPress={() => confirmDecision(req, 'rejected')}
                      >
                        <Text style={styles.rejectText}>Reject</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </>
        ) : null}
        {rows?.map((pend) => (
          <View key={pend.id} style={styles.card}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setOpenVac((prev) => ({ ...prev, [pend.id]: !prev[pend.id] }))}
              testID={`approval-card-${pend.id}`}
            >
              <View style={styles.vacHead}>
                <View style={{ flex: 1 }}>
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
                </View>
                <Text style={dStyles.chevron}>{openVac[pend.id] ? '▾' : '▸'}</Text>
              </View>
              <Text style={dStyles.tap}>
                {openVac[pend.id] ? 'Hide full vacancy details' : 'Tap to read the full vacancy before deciding'}
              </Text>
            </TouchableOpacity>
            {openVac[pend.id] ? (
              <View style={dStyles.body}>
                <DetailGroup
                  title="VACANCY"
                  rows={[
                    <DetailRow key="title" label="Role" value={dv(pend.title)} />,
                    <DetailRow key="company" label="Company" value={dv(pend.company)} />,
                    <DetailRow key="division" label="Division" value={dv(pend.division)} />,
                    <DetailRow key="type" label="Job type" value={dv(pend.type)} />,
                    <DetailRow key="exp" label="Experience" value={dv(pend.exp)} />,
                    <DetailRow key="ctc" label="CTC / Salary" value={dv(pend.ctc)} />,
                    <DetailRow key="qual" label="Qualification" value={dv(pend.qual)} />,
                    <DetailRow key="vac" label="Vacancies" value={dv(pend.vacancies)} />,
                    <DetailRow
                      key="loc"
                      label="Location"
                      value={[pend.location, pend.hq, pend.state].filter((v) => String(v ?? '').trim()).map((v) => String(v)).join(' • ')}
                    />,
                    <DetailRow key="skills" label="Skills" value={dv(pend.skills)} />,
                    <DetailRow key="perks" label="Perks" value={dv(pend.perks)} />,
                    <DetailRow key="target" label="Target roles" value={dv(pend.targetRoles)} />,
                    <DetailRow key="desc" label="Description" value={dv(pend.desc)} />,
                  ]}
                />
                <DetailGroup
                  title="HIRING CONTACT (goes live on approval)"
                  rows={[
                    <DetailRow key="cp" label="Contact person" value={dv(pend.contactPerson)} />,
                    <DetailRow key="phone" label="Mobile" value={dv(pend.phone || pend.mobile)} />,
                    <DetailRow key="email" label="Email" value={dv(pend.email)} />,
                  ]}
                />
                <Text style={dStyles.privacy}>
                  Approve publishes this exactly as written. Reject removes the submission and nothing is
                  published.
                </Text>
              </View>
            ) : null}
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

const dStyles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  chevron: { fontSize: 13, fontWeight: '900', color: Colors.primaryDark, width: 12 },
  title: { fontSize: 12.5, fontWeight: '900', color: '#0f172a' },
  summary: { fontSize: 11, fontWeight: '700', color: '#64748b', marginTop: 2 },
  tap: { fontSize: 10.5, fontWeight: '900', color: Colors.primaryDark },
  body: {
    marginTop: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  group: { gap: 4 },
  groupTitle: { fontSize: 10, fontWeight: '900', color: Colors.primaryDark, letterSpacing: 0.5, marginBottom: 2 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  label: { width: 118, fontSize: 11, fontWeight: '800', color: '#64748b' },
  value: { flex: 1, fontSize: 12, fontWeight: '700', color: '#0f172a', lineHeight: 17 },
  privacy: { fontSize: 11, fontWeight: '700', color: '#92400e', backgroundColor: '#fef3c7', padding: 8, borderRadius: 8 },
});

const styles = StyleSheet.create({
  miniBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  miniBtnText: { color: '#fff', fontSize: 11, fontWeight: '900' },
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
  vacHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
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
