import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { useJobs } from '@/context/jobs';
import { isBookmarked, loadBookmarks, saveBookmarks, toggleBookmark } from '@/lib/bookmarks';
import { callUrl, jobFreshnessBadge, whatsappApplyUrl, type Job } from '@/lib/jobs';
import { colors, radius, WEBSITE_URL } from '@/lib/theme';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {children}
  </View>
);

const MetaRow = ({ label, value }: { label: string; value: string }) =>
  value ? (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  ) : null;

const Pill = ({ label, bg, fg }: { label: string; bg: string; fg: string }) => (
  <View style={[styles.pill, { backgroundColor: bg }]}>
    <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
  </View>
);

export default function JobDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { jobs, loading } = useJobs();
  const job = jobs.find((item) => item.id === id);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void loadBookmarks().then((rows) => {
      if (active && job) setSaved(isBookmarked(rows, job.id));
    });
    return () => {
      active = false;
    };
  }, [job?.id, job]); // eslint-disable-line react-hooks/exhaustive-deps

  const onToggleSave = () => {
    if (!job) return;
    void loadBookmarks().then((rows) => {
      const next = toggleBookmark(rows, job);
      void saveBookmarks(next);
      setSaved(isBookmarked(next, job.id));
    });
  };

  const openWhatsApp = (url: string) => {
    Linking.openURL(url).catch(() => {
      AlertFallback('WhatsApp is not installed or could not open.');
    });
  };

  const openCall = (url: string) => {
    Linking.openURL(url).catch(() => {
      AlertFallback('No dialer available on this device.');
    });
  };

  const openWebsite = () => {
    Linking.openURL(WEBSITE_URL).catch(() => {
      AlertFallback('Could not open the browser right now.');
    });
  };

  if (!job) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Header title="Job Details" onBack={() => router.back()} />
        <View style={styles.body}>
          {loading ? (
            <EmptyState emoji="⏳" title="Loading vacancy…" message="Please wait a moment." />
          ) : (
            <EmptyState
              emoji="🧳"
              title="Vacancy not found"
              message="This job may have been filled or removed."
              actionLabel="Go Back"
              onAction={() => router.back()}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const freshness = jobFreshnessBadge(job);
  const waUrl = whatsappApplyUrl(job);
  const telUrl = callUrl(job.phone);
  const paragraphs = job.desc
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const postedByName = job.postedBy || 'M Divakar Reddy';
  const postedByRole =
    job.postedByRole === 'recruiter'
      ? 'Recruiter'
      : job.postedByRole === 'seeker'
        ? 'Job Seeker'
        : 'Admin';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Header
        title="Job Details"
        onBack={() => router.back()}
        rightLabel={saved ? '🔖' : '📑'}
        onRight={onToggleSave}
      />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>{job.title || 'Pharma vacancy'}</Text>
          <Text style={styles.heroCompany}>{job.company}</Text>

          <View style={styles.pillRow}>
            {job.verified ? <Pill label="✓ Verified" bg="rgba(255,255,255,0.2)" fg={colors.white} /> : null}
            {job.urgent ? <Pill label="Urgent" bg={colors.amber} fg="#7C2D12" /> : null}
            {job.hot ? <Pill label="Hot" bg={colors.danger} fg={colors.white} /> : null}
            <Pill
              label={freshness.label}
              bg="rgba(255,255,255,0.2)"
              fg={colors.white}
            />
          </View>
        </View>

        <Section title="Job Overview">
          <MetaRow label="Headquarters / City" value={job.hq} />
          <MetaRow label="State / Territory" value={job.state} />
          <MetaRow label="Division" value={job.division} />
          <MetaRow label="Role Type" value={job.type} />
          <MetaRow label="Experience" value={job.exp} />
          <MetaRow label="Salary" value={job.ctc} />
          <MetaRow label="Qualification" value={job.qual} />
          <MetaRow label="Vacancies" value={job.vacancies ? String(job.vacancies) : ''} />
          <MetaRow label="Posted" value={job.posted} />
        </Section>

        {paragraphs.length > 0 ? (
          <Section title="Job Description">
            {paragraphs.map((line, index) => (
              <Text key={index} style={styles.para}>
                {line}
              </Text>
            ))}
          </Section>
        ) : null}

        <Section title="Eligibility">
          {job.qual ? <Text style={styles.para}>• {job.qual}</Text> : null}
          {job.exp ? <Text style={styles.para}>• Experience: {job.exp}</Text> : null}
          {job.skills.length > 0 ? (
            <View style={styles.pillRowDark}>
              {job.skills.map((skill) => (
                <Pill key={skill} label={skill} bg={colors.primarySoft} fg={colors.primary} />
              ))}
            </View>
          ) : null}
        </Section>

        <Section title="Territory Details">
          <Text style={styles.para}>
            {[job.hq, job.state, job.division].filter(Boolean).join(' • ') ||
              'Territory details will be shared during the hiring discussion.'}
          </Text>
        </Section>

        {job.perks.length > 0 ? (
          <Section title="Perks">
            <View style={styles.pillRowDark}>
              {job.perks.map((perk) => (
                <Pill key={perk} label={perk} bg="#ECFDF5" fg={colors.whatsappDark} />
              ))}
            </View>
          </Section>
        ) : null}

        <Section title="Apply">
          {waUrl ? (
            <>
              <TouchableOpacity
                style={styles.whatsappBtn}
                onPress={() => openWhatsApp(waUrl)}
                activeOpacity={0.85}
              >
                <Text style={styles.whatsappBtnText}>WhatsApp Apply</Text>
              </TouchableOpacity>
              {telUrl ? (
                <TouchableOpacity
                  style={styles.callBtn}
                  onPress={() => openCall(telUrl)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.callBtnText}>📞 Call HR</Text>
                </TouchableOpacity>
              ) : null}
              <Text style={styles.contactHint}>
                {job.contactPerson
                  ? `Contact: ${job.contactPerson}`
                  : 'Your name, number and applied role are shared automatically.'}
              </Text>
            </>
          ) : (
            <>
              <TouchableOpacity
                style={styles.whatsappBtn}
                onPress={openWebsite}
                activeOpacity={0.85}
              >
                <Text style={styles.whatsappBtnText}>Apply on Website</Text>
              </TouchableOpacity>
              <Text style={styles.contactHint}>
                Hiring contact will be shared once available.
              </Text>
            </>
          )}
        </Section>

        <Text style={styles.postedBy}>
          Posted by {postedByName} • {postedByRole}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function AlertFallback(message: string) {
  Alert.alert('Pharma Jobs Sales', message);
}

function Header({
  title,
  onBack,
  rightLabel,
  onRight,
}: {
  title: string;
  onBack: () => void;
  rightLabel?: string;
  onRight?: () => void;
}) {
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        style={styles.headerBtn}
        accessibilityLabel="Go back"
      >
        <Text style={styles.headerBack}>‹</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle}>{title}</Text>
      {rightLabel ? (
        <TouchableOpacity
          onPress={onRight}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.headerBtn}
          accessibilityLabel="Toggle bookmark"
        >
          <Text style={styles.headerBookmark}>{rightLabel}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.headerBtn} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  headerBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBack: { fontSize: 32, color: colors.white, fontWeight: '700', marginTop: -4 },
  headerBookmark: { fontSize: 18 },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.white,
  },
  body: { padding: 16, paddingBottom: 36 },
  heroCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: 18,
    marginBottom: 14,
  },
  heroTitle: { fontSize: 20, fontWeight: '900', color: colors.white, lineHeight: 26 },
  heroCompany: { marginTop: 4, fontSize: 15, fontWeight: '800', color: '#BBD9F2' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  pillRowDark: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pill: {
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  section: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.primary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 12,
  },
  metaLabel: { fontSize: 13, color: colors.textMuted, fontWeight: '700', flex: 1 },
  metaValue: {
    fontSize: 13.5,
    color: colors.text,
    fontWeight: '800',
    flex: 1.4,
    textAlign: 'right',
  },
  para: { fontSize: 14, color: '#334155', lineHeight: 21.5, marginBottom: 6, fontWeight: '500' },
  whatsappBtn: {
    backgroundColor: colors.whatsapp,
    borderRadius: radius.xl,
    paddingVertical: 15,
    alignItems: 'center',
  },
  whatsappBtnText: { color: colors.white, fontSize: 15.5, fontWeight: '900' },
  callBtn: {
    marginTop: 10,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.xl,
    paddingVertical: 13,
    alignItems: 'center',
  },
  callBtnText: { color: colors.primary, fontSize: 15, fontWeight: '900' },
  contactHint: {
    marginTop: 10,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 17,
    fontWeight: '600',
  },
  postedBy: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: 11.5,
    color: '#94A3B8',
    fontWeight: '700',
  },
});
