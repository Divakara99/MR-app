import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const SUPPORT_EMAIL = 'akhildivakara@gmail.com';
const AI_ENDPOINT = 'https://pharmajobssales.in/api/gemini';

// App-side Gemini (founder's own key). When EXPO_PUBLIC_GEMINI_API_KEY is set
// (mobile/.env.local or EAS secrets), the assistant talks to Google's Gemini
// API directly from the app — no dependence on the website server. Without a
// key, it uses the website endpoint as before (which needs GEMINI_API_KEY on
// Netlify for live answers).
const GEMINI_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY?.trim() || '';
const GEMINI_MODEL = process.env.EXPO_PUBLIC_GEMINI_MODEL?.trim() || 'gemini-3.5-flash';

const AI_SYSTEM_SEEKER =
  'You are Pharma Jobs Sales AI — expert assistant for pharma field-force professionals in India seeking Trainee MR, Field MR, Senior MR, ASM, RSM, ZSM and NSM roles. You help with job search, resume, interview prep, pharma knowledge, RCPA, detailing, territory planning and sales-leadership growth. Be concise, friendly, use Indian pharma context (Sun, Cipla, Dr Reddy\'s, Mankind, Alkem, Torrent, Zydus, Lupin, Abbott, Glenmark, etc). Managed by M Divakar Reddy.';
const AI_SYSTEM_RECRUITER =
  'You are Pharma Jobs Sales AI for a logged-in Recruiter in India. The Recruiter gives jobs; they are not job searching. Help only with vacancy writing, hiring process, field-force interview questions across Trainee MR, Field MR, Senior MR, ASM, RSM, ZSM and NSM roles, candidate screening/shortlisting and support. Do not recommend job searching, Apply Now, saved jobs or Free/Starter/Pro subscriptions to the Recruiter. Clearly state that Recruiters do not need a plan if pricing is mentioned. Candidate name, mobile and email remain hidden; contact goes through Admin after candidate consent. Be concise and practical. Managed by M Divakar Reddy.';

type ChatTurn = { role: 'user' | 'model'; text: string };

/** Direct Gemini REST call from the app. Returns null when the key is absent. */
const callGeminiDirect = async (prompt: string, audience: 'seeker' | 'recruiter', history: ChatTurn[]): Promise<string | null> => {
  if (!GEMINI_KEY) return null;
  const contents = history.slice(-6).map((item) => ({ role: item.role, parts: [{ text: item.text }] }));
  contents.push({ role: 'user', parts: [{ text: prompt }] });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: audience === 'recruiter' ? AI_SYSTEM_RECRUITER : AI_SYSTEM_SEEKER }] },
        contents,
      }),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (!res.ok) throw new Error(data.error?.message || 'Gemini request failed. Please try again.');
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!text.trim()) throw new Error('AI returned an empty response. Please try again.');
  return text;
};

const SUPPORT_TICKET_REASONS = [
  'Login / account issue',
  'Job Seeker profile issue',
  'Job application / Apply Now issue',
  'Subscription / sponsored ad issue',
  'Recruiter vacancy approval issue',
  'Wrong vacancy details / report a job',
  'Candidate contact request issue',
  'Account deletion help',
  'Privacy / personal data request',
  'Technical problem in the app',
  'Other proper reason',
];

const SEEKER_AI_WELCOME =
  'Hi! I’m your Pharma Jobs Sales AI assistant 👋\n\nTry me:\n• “Resume for B.Pharm fresher”\n• “Interview Q&A for ASM/RSM roles”\n• “Best Hyderabad vacancies for 2 yrs exp”\n\nNeed help from Admin? Tap “Raise Support Ticket” below or type “raise support ticket”. Please give a proper reason so we can solve it quickly.';

const RECRUITER_AI_WELCOME =
  'Hi! I’m your Pharma Jobs Sales recruiter assistant 👋\n\nI can help you with:\n• Writing a clear vacancy description for any role from Trainee MR to NSM\n• Interview questions for MR to NSM candidates\n• Candidate screening & shortlist checklists\n• Improving response to your vacancy\n\nJob search and subscription plans are for Job Seekers only — your Recruiter account does not need a plan. Need Admin help? Tap “Raise Support Ticket” below.';

type Msg = { role: 'user' | 'assistant'; text: string };
type Profile = { role: string; name: string; mobile: string; email: string };
type Ticket = {
  id: string;
  ticketNo?: string;
  category?: string;
  subject?: string;
  status?: string;
  createdAt?: string;
};

const normalizeMobile = (value: string) => value.replace(/[^0-9]/g, '').slice(-10);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AiChatScreen() {
  const { session } = useAuth();
  const [role, setRole] = useState<'seeker' | 'recruiter'>('seeker');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [messages, setMessages] = useState<Msg[]>([{ role: 'assistant', text: SEEKER_AI_WELCOME }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [showTicket, setShowTicket] = useState(false);

  // Support ticket form
  const [tName, setTName] = useState('');
  const [tMobile, setTMobile] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tCategory, setTCategory] = useState('');
  const [tSubject, setTSubject] = useState('');
  const [tDetails, setTDetails] = useState('');
  const [tBusy, setTBusy] = useState(false);

  const loadOwn = useCallback(async () => {
    const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
    if (Array.isArray(profiles) && profiles.length > 0) {
      const first = profiles[0] as Profile;
      setProfile(first);
      if (first.role === 'recruiter') {
        setRole('recruiter');
        setMessages([{ role: 'assistant', text: RECRUITER_AI_WELCOME }]);
      }
      if (!tName) setTName(first.name ?? '');
      if (!tMobile) setTMobile(first.mobile ?? '');
      if (!tEmail) setTEmail(first.email ?? session?.user.email ?? '');
      const { data: records } = await supabase.rpc('list_app_sync_records', {
        p_collection_key: 'support_tickets',
      });
      if (Array.isArray(records)) {
        const own = (records as { record_id: string; payload: Record<string, unknown> }[])
          .map((r) => ({ ...(r.payload as object), id: r.record_id }))
          .filter((t) => normalizeMobile(String((t as Ticket & { mobile?: string }).mobile ?? '')) === normalizeMobile(first.mobile ?? ''));
        setTickets(own as Ticket[]);
      }
    } else {
      setTEmail(session?.user.email ?? '');
    }
  }, [session?.user.email, tName]);

  useEffect(() => {
    void loadOwn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const quickChips =
    role === 'recruiter'
      ? ['Write MR to NSM vacancy JD', 'Interview questions for ASM', 'Candidate shortlist checklist', 'Improve vacancy response']
      : ['Resume for fresher', 'Mankind interview Q&A', 'Best salary in Hyderabad', 'RCPA tips'];

  const openTicketForm = () => {
    setShowTicket(true);
  };

  const send = async (override?: string) => {
    const prompt = (override ?? input).trim();
    if (!prompt || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: prompt }]);
    const lower = prompt.toLowerCase();
    if (
      lower.includes('raise support ticket') ||
      lower.includes('raise a ticket') ||
      lower.includes('support ticket') ||
      lower.includes('raise ticket')
    ) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: 'Sure — I am opening the support ticket form. Please select a proper reason and explain the issue clearly with your registered mobile number so Admin can help quickly.',
        },
      ]);
      openTicketForm();
      return;
    }
    if (lower.includes('contact support') || lower.includes('support email') || lower === 'support') {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `You can contact Pharma Jobs Sales Support at ${SUPPORT_EMAIL}. For faster tracking, tap “Raise Support Ticket” below and give a proper reason. I am opening the ticket form for you.`,
        },
      ]);
      openTicketForm();
      return;
    }

    setLoading(true);
    const history: ChatTurn[] = messages
      .map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('model' as const), text: m.text }))
      .slice(-6);
    try {
      let reply: string | null = null;
      try {
        // 1) App's own Gemini key (works even when the website is unreachable).
        reply = await callGeminiDirect(prompt, role, history);
      } catch (directError) {
        // 2) Website endpoint fallback (shared server logic + rate limits).
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        const res = await fetch(AI_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ prompt, audience: role, history }),
        });
        const data = (await res.json().catch(() => ({}))) as { text?: string };
        if (!res.ok) {
          throw new Error(
            directError instanceof Error && directError.message
              ? directError.message
              : data.text || 'AI request failed. Please try again.',
          );
        }
        reply = data.text || 'No response';
      }
      setMessages((prev) => [...prev, { role: 'assistant', text: reply || 'No response' }]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text:
            error instanceof Error && error.message
              ? error.message
              : role === 'recruiter'
                ? 'I could not connect right now. Quick recruiter tip: mention HQ, experience, qualification, CTC and joining timeline clearly in your vacancy. Please try again in a moment.'
                : 'I could not connect right now. Quick tip: highlight your HQ, RCPA & achievements. Please try again in a moment.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const submitTicket = async () => {
    const name = tName.trim().replace(/\s+/g, ' ');
    const mobile = normalizeMobile(tMobile);
    const email = tEmail.trim().toLowerCase();
    const subject = tSubject.trim().replace(/\s+/g, ' ');
    const details = tDetails.trim().replace(/\s+/g, ' ');
    if (name.length < 3) return Alert.alert('Support ticket', 'Please enter your full name.');
    if (mobile.length !== 10)
      return Alert.alert('Support ticket', 'Please enter a correct 10-digit mobile number.');
    if (!EMAIL_RE.test(email))
      return Alert.alert('Support ticket', 'Please enter a valid email address.');
    if (!tCategory)
      return Alert.alert('Support ticket', 'Please select a proper reason for raising this support ticket.');
    if (subject.length < 5)
      return Alert.alert('Support ticket', 'Please write a clear subject with at least 5 characters.');
    if (details.length < 20)
      return Alert.alert(
        'Support ticket',
        'Please explain your issue with a proper reason in at least 20 characters so Admin can understand it clearly.',
      );
    if (details.length > 1000)
      return Alert.alert('Support ticket', 'Please keep the issue details within 1000 characters.');

    setTBusy(true);
    try {
      const now = new Date().toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
      const id = `support-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const ticketNo = `MR-SUP-2026-${String(Date.now()).slice(-6)}`;
      const payload = {
        ticketNo,
        name,
        mobile,
        email,
        role,
        category: tCategory,
        subject,
        details,
        status: 'open',
        source: 'ai',
        createdAt: now,
        updatedAt: now,
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'support_tickets',
        p_record_id: id,
        p_position: 0,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      setTickets((prev) => [{ ...payload, id }, ...prev]);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `✅ Your support ticket ${ticketNo} has been raised successfully.\n\nReason: ${tCategory}\nSubject: ${subject}\nStatus: Open\n\nAdmin will review it. For urgent help, email ${SUPPORT_EMAIL} and mention your ticket number.`,
        },
      ]);
      setShowTicket(false);
      setTCategory('');
      setTSubject('');
      setTDetails('');
      Alert.alert('Support ticket raised ✅', `${ticketNo} — Admin will review it.`);
    } catch (e) {
      Alert.alert('Could not raise ticket', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setTBusy(false);
    }
  };

  const openMail = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
      Alert.alert('Email', 'No email app is available on this device.'),
    );
  };

  const statusTone = (status?: string) =>
    status === 'open'
      ? { bg: '#fef3c7', fg: '#92400e' }
      : status === 'in-progress'
        ? { bg: '#e0f2fe', fg: '#075985' }
        : status === 'resolved'
          ? { bg: '#dcfce7', fg: '#166534' }
          : { bg: '#f1f5f9', fg: '#475569' };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerIcon}>
          <Text style={styles.headerIconText}>✨</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Pharma Jobs Sales AI Assistant</Text>
          <Text style={styles.headerSub}>
            {role === 'recruiter'
              ? 'Vacancy writing • Interview questions • Shortlisting • Support tickets'
              : 'Resume • Interview • RCPA • Salary • Support tickets'}
          </Text>
        </View>
        <View style={styles.online}>
          <View style={styles.onlineDot} />
          <Text style={styles.onlineText}>ONLINE</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}
      >
        <ScrollView
          style={styles.chat}
          contentContainerStyle={styles.chatBody}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map((m, i) => (
            <View
              key={i}
              style={[styles.bubbleRow, m.role === 'user' ? styles.bubbleRight : styles.bubbleLeft]}
            >
              <Text style={[styles.bubble, m.role === 'user' ? styles.bubbleUser : styles.bubbleAi]}>
                {m.text}
              </Text>
            </View>
          ))}
          {loading && (
            <View style={[styles.bubbleRow, styles.bubbleLeft]}>
              <Text style={[styles.bubble, styles.bubbleAi]}>Thinking…</Text>
            </View>
          )}

          {/* Support help + tickets live INSIDE the chat scroll so the
              answer area and the reply box always get full screen space. */}
          <View style={styles.helpCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.helpTitle}>Need help from Admin? Raise a support ticket</Text>
              <Text style={styles.helpSub}>
                Select a proper reason, write your registered mobile and issue clearly. Support email:{' '}
                <Text style={styles.helpMail} onPress={openMail}>{SUPPORT_EMAIL}</Text>
              </Text>
            </View>
            <View style={styles.helpBtns}>
              <TouchableOpacity style={styles.raiseBtn} onPress={openTicketForm}>
                <Text style={styles.raiseText}>Raise Ticket</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.emailBtn} onPress={openMail}>
                <Text style={styles.emailText}>Email</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.ticketsCard}>
            <Text style={styles.ticketsTitle}>My Support Tickets ({tickets.length})</Text>
            {tickets.length === 0 ? (
              <Text style={styles.ticketsEmpty}>
                No support ticket raised yet. For login, profile, vacancy, plan or technical help, raise
                a ticket with a proper reason.
              </Text>
            ) : (
              tickets.slice(0, 3).map((t) => {
                const tone = statusTone(t.status);
                return (
                  <View key={t.id} style={styles.ticketRow}>
                    <Text style={styles.ticketNo}>{t.ticketNo}</Text>
                    <Text style={styles.ticketSubject} numberOfLines={1}>{t.subject}</Text>
                    <View style={[styles.ticketStatus, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.ticketStatusText, { color: tone.fg }]}>
                        {(t.status ?? 'open').toUpperCase()}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>

        <View style={styles.chipsRow}>
          <TouchableOpacity style={styles.ticketChip} onPress={openTicketForm}>
            <Text style={styles.ticketChipText}>📄 Raise Support Ticket</Text>
          </TouchableOpacity>
          {quickChips.map((q) => (
            <TouchableOpacity key={q} style={styles.chip} onPress={() => void send(q)}>
              <Text style={styles.chipText}>{q}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.inputRow}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask anything about pharma jobs…"
            placeholderTextColor="#94a3b8"
            style={styles.input}
            onSubmitEditing={() => void send()}
            returnKeyType="send"
            multiline
          />
          <TouchableOpacity
            disabled={loading || !input.trim()}
            onPress={() => void send()}
            style={[styles.sendBtn, (loading || !input.trim()) && { opacity: 0.5 }]}
          >
            <Text style={styles.sendText}>➤</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Support help card + tickets render inside the chat scroll above so
          the reply box and answers always keep the full screen height. */}

      {/* Support ticket modal */}
      <Modal visible={showTicket} animationType="slide" transparent onRequestClose={() => setShowTicket(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Raise Support Ticket</Text>
              <TouchableOpacity onPress={() => setShowTicket(false)} hitSlop={10}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 480 }}>
              <Field label="Full name" value={tName} onChangeText={setTName} />
              <Field label="Registered mobile" value={tMobile} onChangeText={setTMobile} keyboardType="phone-pad" />
              <Field label="Email" value={tEmail} onChangeText={setTEmail} keyboardType="email-address" />
              <Text style={styles.formLabel}>Proper reason *</Text>
              <View style={styles.reasonList}>
                {SUPPORT_TICKET_REASONS.map((r) => (
                  <TouchableOpacity
                    key={r}
                    onPress={() => setTCategory(r)}
                    style={[styles.reasonChip, tCategory === r && styles.reasonChipOn]}
                  >
                    <Text style={[styles.reasonText, tCategory === r && styles.reasonTextOn]}>{r}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Field label="Subject" value={tSubject} onChangeText={setTSubject} placeholder="Short summary" />
              <Text style={styles.formLabel}>Issue details * (min 20 characters)</Text>
              <TextInput
                value={tDetails}
                onChangeText={setTDetails}
                placeholder="Explain the issue clearly with your registered mobile number…"
                placeholderTextColor="#94a3b8"
                multiline
                style={[styles.input, { minHeight: 110, textAlignVertical: 'top' }]}
              />
              <TouchableOpacity
                disabled={tBusy}
                onPress={() => void submitTicket()}
                style={[styles.submitTicket, tBusy && { opacity: 0.6 }]}
              >
                <Text style={styles.submitTicketText}>{tBusy ? 'Submitting…' : 'Submit Ticket'}</Text>
              </TouchableOpacity>
              <Text style={styles.modalNote}>
                Your ticket will appear under My Support Tickets and in Admin Support Tickets.
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'phone-pad' | 'email-address';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.formLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'words'}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#7c3aed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconText: { fontSize: 18 },
  headerTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  headerSub: { fontSize: 11, fontWeight: '700', color: '#64748b', marginTop: 1 },
  online: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#059669', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  onlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  onlineText: { color: '#fff', fontSize: 9.5, fontWeight: '900' },
  chat: { flex: 1, backgroundColor: '#f8fafc' },
  chatBody: { padding: 14, gap: 10 },
  bubbleRow: { flexDirection: 'row' },
  bubbleLeft: { justifyContent: 'flex-start' },
  bubbleRight: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', borderRadius: 16, paddingHorizontal: 13, paddingVertical: 10, fontSize: 13.5, lineHeight: 19 },
  bubbleAi: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', color: '#0f172a' },
  bubbleUser: { backgroundColor: '#0284c7', color: '#fff', fontWeight: '600' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border },
  ticketChip: { backgroundColor: '#0284c7', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
  ticketChipText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  chip: { borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
  chipText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  inputRow: { flexDirection: 'row', gap: 9, alignItems: 'flex-end', paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border },
  input: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1.5,
    borderColor: '#94a3b8',
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14.5,
    color: '#0f172a',
    maxHeight: 110,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#0284c7', alignItems: 'center', justifyContent: 'center' },
  sendText: { color: '#fff', fontSize: 18, fontWeight: '900' },
  helpCard: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    marginTop: 14,
    backgroundColor: '#eef6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 14,
    padding: 12,
  },
  helpTitle: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
  helpSub: { fontSize: 11.5, color: '#475569', marginTop: 3, lineHeight: 16 },
  helpMail: { color: '#0284c7', fontWeight: '900' },
  helpBtns: { gap: 7 },
  raiseBtn: { backgroundColor: '#0f172a', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
  raiseText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  emailBtn: { borderWidth: 1.5, borderColor: '#cbd5e1', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  emailText: { fontSize: 11.5, fontWeight: '900', color: '#334155' },
  ticketsCard: { marginTop: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, gap: 7 },
  ticketsTitle: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
  ticketsEmpty: { fontSize: 11.5, color: '#94a3b8', lineHeight: 16, fontWeight: '600' },
  ticketRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f8fafc', borderRadius: 9, paddingHorizontal: 9, paddingVertical: 7 },
  ticketNo: { fontSize: 10.5, fontWeight: '900', color: '#0f172a', fontFamily: 'monospace' },
  ticketSubject: { flex: 1, fontSize: 11.5, color: '#64748b', fontWeight: '700' },
  ticketStatus: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5 },
  ticketStatusText: { fontSize: 9, fontWeight: '900' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, gap: 6 },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { fontSize: 17, fontWeight: '900', color: '#0f172a' },
  modalClose: { fontSize: 20, fontWeight: '900', color: '#94a3b8', padding: 4 },
  field: { gap: 5, marginTop: 8 },
  formLabel: { fontSize: 12, fontWeight: '800', color: '#334155' },
  reasonList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 6 },
  reasonChip: { borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  reasonChipOn: { backgroundColor: '#0284c7', borderColor: '#0284c7' },
  reasonText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  reasonTextOn: { color: '#fff' },
  submitTicket: { backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
  submitTicketText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  modalNote: { fontSize: 11, color: '#94a3b8', textAlign: 'center', marginTop: 9, lineHeight: 15 },
});
