import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  LEGAL_POLICY_DATE,
  PRIVACY_SECTIONS,
  SUPPORT_EMAIL,
  SUPPORT_TICKET_REASONS,
  TERMS_SECTIONS,
} from '@/lib/legal';
import {
  loadMyTickets,
  statusColors,
  statusLabel,
  submitTicket,
  type SupportTicket,
} from '@/lib/support';
import { colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type Tab = 'privacy' | 'terms' | 'support';

/**
 * Privacy Policy & Legal — one screen, three tabs:
 *   Privacy Policy | Terms | Support (Raise Ticket + My Tickets tracking).
 * The Support tab is a real ticket system: submit (Subject, Category,
 * Description) and track Ticket ID, date, status badge and Admin updates.
 */
export default function LegalScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'support' ? 'support' : 'privacy');
  const sections = tab === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  const openMail = () => {
    Alert.alert('Support email', SUPPORT_EMAIL, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open Email',
        onPress: () => {
          if (typeof window !== 'undefined' && typeof window.open === 'function') {
            window.open(`mailto:${SUPPORT_EMAIL}`);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy Policy &amp; Legal</Text>
      </View>

      <View style={styles.tabs}>
        {([
          ['privacy', 'Privacy Policy'],
          ['terms', 'Terms'],
          ['support', 'Support'],
        ] as [Tab, string][]).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && styles.tabOn]}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'support' ? (
        <SupportPanel />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.effective}>Effective {LEGAL_POLICY_DATE}</Text>
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              {section.intro ? <Text style={styles.intro}>{section.intro}</Text> : null}
              {section.bullets.map((bullet, i) => (
                <Text key={i} style={styles.bullet}>
                  • {bullet}
                </Text>
              ))}
            </View>
          ))}
          <Text style={styles.footer}>
            Pharma Jobs Sales • The MR to NSM Jobs Network • Managed by M Divakar Reddy
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/** Raise Ticket form + My Tickets tracking (status badges + Admin updates). */
function SupportPanel() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await loadMyTickets();
      setTickets(rows);
    } catch {
      /* list stays empty — form still usable */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Pull-to-refresh re-fetches live ticket data from the backend.
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // Reload whenever the screen regains focus (fresh data after returning
  // from other screens / app switch) — never stale.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const submit = async () => {
    if (subject.trim().length < 4) {
      Alert.alert('Support ticket', 'Enter a clear subject (at least 4 characters).');
      return;
    }
    if (!category) {
      Alert.alert('Support ticket', 'Choose the reason/category for your ticket.');
      return;
    }
    if (details.trim().length < 20) {
      Alert.alert(
        'Support ticket',
        'Please explain your issue in at least 20 characters so Admin can understand it clearly.',
      );
      return;
    }
    if (details.length > 1000) {
      return Alert.alert('Support ticket', 'Please keep the issue details within 1000 characters.');
    }
    setBusy(true);
    try {
      const raised = await submitTicket({
        subject: subject.trim(),
        category,
        details: details.trim(),
      });
      const ticketNo = raised.ticketNo;
      setSubject('');
      setCategory('');
      setDetails('');
      // Show the new ticket immediately, then reconcile on next refresh.
      setTickets((prev) => [
        {
          id: `local-${ticketNo}`,
          ticketNo,
          subject: subject.trim(),
          category,
          details: details.trim(),
          status: 'open',
          createdAt: new Date().toLocaleString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
          }),
        },
        ...prev,
      ]);
      Alert.alert(
        'Support ticket raised ✅',
        `${ticketNo} — Admin will review it. Track it under My Tickets below. For urgent help, email ${SUPPORT_EMAIL} and mention your ticket number.`,
      );
    } catch (e) {
      Alert.alert('Could not raise ticket', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const openMail = () => {
    Alert.alert('Support email', SUPPORT_EMAIL, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open Email',
        onPress: () => {
          if (typeof window !== 'undefined' && typeof window.open === 'function') {
            window.open(`mailto:${SUPPORT_EMAIL}`);
          }
        },
      },
    ]);
  };

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
      }
    >
      {/* Raise ticket form */}
      <View style={styles.section}>
        <Text style={styles.formTitle}>Raise a Support Ticket</Text>
        <Text style={styles.label}>Subject</Text>
        <TextInput
          style={styles.input}
          value={subject}
          onChangeText={setSubject}
          placeholder="Short summary, e.g. Payment not activated"
          placeholderTextColor="#94A3B8"
          maxLength={120}
        />
        <Text style={styles.label}>Category</Text>
        <View style={styles.reasonWrap}>
          {SUPPORT_TICKET_REASONS.map((r) => (
            <TouchableOpacity
              key={r}
              onPress={() => setCategory(r)}
              style={[styles.reason, category === r && styles.reasonOn]}
              activeOpacity={0.8}
            >
              <Text style={[styles.reasonText, category === r && styles.reasonTextOn]}>{r}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.inputMultiline]}
          value={details}
          onChangeText={setDetails}
          placeholder="Explain your issue clearly (min 20 characters). Include your registered mobile number."
          placeholderTextColor="#94A3B8"
          multiline
          numberOfLines={5}
          maxLength={1000}
        />
        <TouchableOpacity
          style={[styles.submitBtn, busy && { opacity: 0.6 }]}
          onPress={() => void submit()}
          disabled={busy}
          activeOpacity={0.85}
        >
          {busy ? <ActivityIndicator color="#fff" /> : null}
          <Text style={styles.submitBtnText}>{busy ? 'Submitting…' : 'Submit Ticket'}</Text>
        </TouchableOpacity>
      </View>

      {/* My tickets / tracking */}
      <View style={styles.section}>
        <View style={styles.trackHead}>
          <Text style={styles.formTitle}>My Tickets</Text>
          <TouchableOpacity onPress={() => void load()} hitSlop={8}>
            <Text style={styles.refreshText}>↻ Refresh</Text>
          </TouchableOpacity>
        </View>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 14 }} />
        ) : tickets.length === 0 ? (
          <Text style={styles.emptyText}>
            No tickets yet. Raise one above — it appears here with its Ticket ID, date and status.
          </Text>
        ) : (
          <View style={styles.ticketList}>
            {tickets.map((t) => {
              const tone = statusColors(t.status);
              const adminReply = (t.reply ?? t.adminReply ?? '').trim();
              return (
                <View key={t.id} style={styles.ticketCard}>
                  <View style={styles.ticketTop}>
                    <Text style={styles.ticketNo}>{t.ticketNo ?? t.id.slice(0, 16)}</Text>
                    <View style={[styles.statusBadge, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: tone.fg }]}>
                        {statusLabel(t.status)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.ticketSubject}>{t.subject ?? '(no subject)'}</Text>
                  <Text style={styles.ticketMeta}>
                    {t.category ? `${t.category} • ` : ''}
                    {t.createdAt ? `Raised ${t.createdAt}` : ''}
                  </Text>
                  {adminReply ? (
                    <View style={styles.replyBox}>
                      <Text style={styles.replyLabel}>Admin reply / update</Text>
                      <Text style={styles.replyText}>{adminReply}</Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>

      <Text style={styles.footer}>
        Urgent? Email <Text style={styles.mail} onPress={openMail}>{SUPPORT_EMAIL}</Text> with your ticket number.
      </Text>
      <View style={{ height: 44 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '900' },
  tabs: { flexDirection: 'row', gap: 8, padding: 14, paddingBottom: 4 },
  tab: { flex: 1, borderWidth: 1.5, borderColor: '#cbd5e1', backgroundColor: '#fff', borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#0A4D8C', borderColor: '#0A4D8C' },
  tabText: { fontSize: 13, fontWeight: '900', color: '#475569' },
  tabTextOn: { color: '#fff' },
  body: { padding: 16, gap: 12 },
  effective: { fontSize: 11.5, fontWeight: '900', color: '#94a3b8', letterSpacing: 0.5 },
  section: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 15, gap: 7 },
  sectionTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  intro: { fontSize: 13, color: '#475569', lineHeight: 19.5, fontWeight: '600' },
  bullet: { fontSize: 12.5, color: '#334155', lineHeight: 19.5, fontWeight: '500' },
  footer: { fontSize: 11.5, color: '#94a3b8', textAlign: 'center', fontWeight: '700', marginTop: 6 },
  mail: { color: '#0284c7', fontWeight: '900' },
  formTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  label: { fontSize: 12, fontWeight: '800', color: colors.textMuted, marginTop: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.text,
  },
  inputMultiline: { minHeight: 110, textAlignVertical: 'top' },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reason: {
    backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0', borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  reasonOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  reasonText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  reasonTextOn: { color: colors.primaryDark },
  submitBtn: {
    backgroundColor: colors.primary, borderRadius: 999, paddingVertical: 14,
    alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 10,
  },
  submitBtnText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  trackHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshText: { color: colors.primary, fontWeight: '900', fontSize: 13 },
  emptyText: { color: '#64748b', fontSize: 13, lineHeight: 20, fontWeight: '600' },
  ticketList: { gap: 10, marginTop: 4 },
  ticketCard: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, gap: 5 },
  ticketTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ticketNo: { fontSize: 12.5, fontWeight: '900', color: colors.primaryDark },
  statusBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusBadgeText: { fontSize: 11, fontWeight: '900' },
  ticketSubject: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  ticketMeta: { fontSize: 11.5, color: '#64748b', fontWeight: '700' },
  replyBox: { backgroundColor: '#EFF6FF', borderRadius: 10, padding: 10, gap: 3, marginTop: 2 },
  replyLabel: { fontSize: 10.5, fontWeight: '900', color: '#1d4ed8', letterSpacing: 0.4 },
  replyText: { fontSize: 12.5, color: '#1e3a8a', lineHeight: 18, fontWeight: '600' },
});
