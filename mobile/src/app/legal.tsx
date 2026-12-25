import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { LEGAL_POLICY_DATE, PRIVACY_SECTIONS, SUPPORT_EMAIL, SUPPORT_TICKET_REASONS, TERMS_SECTIONS } from '@/lib/legal';
import { colors } from '@/lib/theme';

type Tab = 'privacy' | 'terms' | 'support';

export default function LegalScreen() {
  const [tab, setTab] = useState<Tab>('privacy');
  const sections = tab === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  const openMail = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
      Alert2('Email', 'No email app is available on this device.'),
    );
  };

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.topInset} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Legal &amp; Support</Text>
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

      <ScrollView contentContainerStyle={styles.body}>
        {tab === 'support' ? (
          <View style={styles.supportWrap}>
            <View style={styles.supportCard}>
              <Text style={styles.supportTitle}>Contact Support</Text>
              <Text style={styles.supportBody}>
                For privacy questions, data requests or account help, email{' '}
                <Text style={styles.mail} onPress={openMail}>{SUPPORT_EMAIL}</Text> or raise a support
                ticket from the AI Assistant. Include your registered mobile number and ticket number, if
                available, so Admin can identify your request quickly.
              </Text>
              <TouchableOpacity style={styles.supportBtn} onPress={() => router.push('/ai')}>
                <Text style={styles.supportBtnText}>✨ Raise Support Ticket in AI Chat</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.supportBtnGhost} onPress={openMail}>
                <Text style={styles.supportBtnGhostText}>✉ Email {SUPPORT_EMAIL}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.supportCard}>
              <Text style={styles.supportTitle}>Proper reasons for a ticket</Text>
              <View style={styles.reasonList}>
                {SUPPORT_TICKET_REASONS.map((r) => (
                  <View key={r} style={styles.reason}>
                    <Text style={styles.reasonText}>{r}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.supportCard}>
              <Text style={styles.supportTitle}>Job safety</Text>
              <Text style={styles.supportBody}>
                Never pay money to any person promising a job. Report suspicious vacancy or payment
                requests through the support ticket option in AI Assistant.
              </Text>
            </View>
          </View>
        ) : (
          <>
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
          </>
        )}
        <View style={{ height: 44 }} />
      </ScrollView>
    </View>
  );
}

function Alert2(title: string, message: string) {
  // Local helper so this screen never imports Alert just for one case.
  if (typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(`${title}\n\n${message}`);
  }
}

const styles = StyleSheet.create({
  topInset: { backgroundColor: colors.primary },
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
  supportWrap: { gap: 12 },
  supportCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 16, padding: 16, gap: 10 },
  supportTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  supportBody: { fontSize: 13, color: '#475569', lineHeight: 20 },
  mail: { color: '#0284c7', fontWeight: '900' },
  supportBtn: { backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  supportBtnText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  supportBtnGhost: { borderWidth: 1.5, borderColor: '#cbd5e1', borderRadius: 999, paddingVertical: 13, alignItems: 'center' },
  supportBtnGhostText: { color: '#334155', fontWeight: '900', fontSize: 13.5 },
  reasonList: { gap: 7 },
  reason: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  reasonText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
});
