import { SafeAreaView } from 'react-native-safe-area-context';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const STEPS = [
  { n: '01', t: 'Post a vacancy free', d: 'Fill the recruiter form. No Job Seeker subscription plan is needed.' },
  { n: '02', t: 'Admin verifies', d: 'M Divakar Reddy reviews the vacancy before it goes LIVE for Job Seekers.' },
  { n: '03', t: 'Open Candidates List', d: 'Tap a candidate to see anonymous job-fit details, then request contact through Admin.' },
];

export default function RecruitersScreen() {
  // Recruiters-only flow page — Job Seekers never see this content.
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    void supabase
      .rpc('list_auth_profiles_for_current_user')
      .then(
        ({ data }) => {
          setRole(
            Array.isArray(data) && data.length > 0
              ? ((data[0] as { role: string }).role ?? 'seeker')
              : 'seeker',
          );
        },
        () => setRole('seeker'),
      );
  }, []);

  if (role === 'seeker') {
    return (
      <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.topInset} />
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
            <Text style={styles.backGlyph}>‹</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>For Recruiters</Text>
        </View>
        <View style={styles.gate}>
          <Text style={styles.gateEmoji}>🔒</Text>
          <Text style={styles.gateTitle}>Recruiters only</Text>
          <Text style={styles.gateText}>
            This page is for Recruiters. As a Job Seeker you can Post a Vacancy, browse vacancies and
            apply after revealing the hiring contact.
          </Text>
          <TouchableOpacity
            style={styles.gateBtn}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          >
            <Text style={styles.gateBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>For Recruiters</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <Text style={styles.heroTag}>RECRUITER FLOW</Text>
          <Text style={styles.heroTitle}>Post, approve &amp; shortlist</Text>
          <Text style={styles.heroSub}>
            Pharma Jobs Sales — The MR to NSM Jobs Network. Hire verified pharma field-force talent from
            Trainee MR to NSM, free.
          </Text>
          <View style={styles.steps}>
            {STEPS.map((s) => (
              <View key={s.n} style={styles.stepRow}>
                <View style={styles.stepNum}>
                  <Text style={styles.stepNumText}>{s.n}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepTitle}>{s.t}</Text>
                  <Text style={styles.stepDesc}>{s.d}</Text>
                </View>
              </View>
            ))}
          </View>
          <View style={styles.ctaRow}>
            <TouchableOpacity style={styles.ctaPrimary} onPress={() => router.push('/post-vacancy')}>
              <Text style={styles.ctaPrimaryText}>➕ Post Vacancy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctaGhost} onPress={() => router.push('/candidates')}>
              <Text style={styles.ctaGhostText}>👥 Candidates List</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>🆓 Recruiters: no plan needed</Text>
          <Text style={styles.cardBody}>
            Recruiters register free, post vacancies for Admin approval and view anonymous candidate
            profiles. Paid plans are only for Job Seeker contact access.
          </Text>
        </View>

        <View style={[styles.card, { borderColor: '#a7f3d0', backgroundColor: '#ecfdf5' }]}>
          <Text style={[styles.cardTitle, { color: '#065f46' }]}>🛡️ Candidate privacy</Text>
          <Text style={[styles.cardBody, { color: '#065f46' }]}>
            Candidate name, mobile number and email ID stay hidden. Contact is shared only through Admin
            after candidate consent.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>✅ Why post here</Text>
          <Text style={styles.cardBody}>
            • Founder-verified vacancies build trust with Job Seekers{'\n'}
            • Real hiring contacts only — masked until the reveal rules apply{'\n'}
            • HQ-wise targeting across India (MR to NSM roles){'\n'}
            • Free — no registration, training or placement charges to candidates
          </Text>
        </View>

        <TouchableOpacity style={styles.aiBtn} onPress={() => router.push('/ai')}>
          <Text style={styles.aiBtnText}>✨ Open AI Assistant — write your vacancy JD</Text>
        </TouchableOpacity>
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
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
  body: { padding: 16, gap: 12 },
  hero: { backgroundColor: '#0c4a6e', borderRadius: 20, padding: 18, gap: 12 },
  heroTag: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4, color: '#7dd3fc' },
  heroTitle: { fontSize: 24, fontWeight: '900', color: '#fff' },
  heroSub: { fontSize: 13, color: '#e0f2fe', lineHeight: 19 },
  steps: { gap: 14, marginTop: 4 },
  stepRow: { flexDirection: 'row', gap: 11, alignItems: 'flex-start' },
  stepNum: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 13, fontWeight: '900', color: '#0c4a6e' },
  stepTitle: { fontSize: 14.5, fontWeight: '900', color: '#fff' },
  stepDesc: { fontSize: 12.5, color: '#bae6fd', lineHeight: 17.5, marginTop: 2 },
  ctaRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  ctaPrimary: { flex: 1, backgroundColor: '#fbbf24', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  ctaPrimaryText: { fontSize: 14.5, fontWeight: '900', color: '#422006' },
  ctaGhost: { flex: 1, backgroundColor: '#fff', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  ctaGhostText: { fontSize: 14.5, fontWeight: '900', color: '#0c4a6e' },
  card: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#e2e8f0', borderRadius: 16, padding: 15, gap: 6 },
  cardTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  cardBody: { fontSize: 13, color: '#475569', lineHeight: 20 },
  aiBtn: { backgroundColor: '#7c3aed', borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  aiBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '900' },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  gateEmoji: { fontSize: 44 },
  gateTitle: { fontSize: 19, fontWeight: '900', color: '#0f172a' },
  gateText: { fontSize: 13.5, color: '#64748b', textAlign: 'center', lineHeight: 20, fontWeight: '600' },
  gateBtn: { marginTop: 12, backgroundColor: '#0A4D8C', borderRadius: 999, paddingHorizontal: 26, paddingVertical: 13 },
  gateBtnText: { color: '#fff', fontWeight: '900', fontSize: 14.5 },
});
