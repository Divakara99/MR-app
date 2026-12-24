import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { jobFreshnessBadge, type Job } from '@/lib/jobs';
import { shareJob } from '@/lib/share';
import { colors, radius } from '@/lib/theme';

type Props = {
  job: Job;
  onPress: () => void;
  saved?: boolean;
  onToggleSave?: () => void;
};

const Badge = ({ label, bg, fg }: { label: string; bg: string; fg: string }) => (
  <View style={[styles.badge, { backgroundColor: bg }]}>
    <Text style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
      {label}
    </Text>
  </View>
);

/** White vacancy card on #F4F6F9 — role, company, HQ, division, exp, salary. */
export function JobCard({ job, onPress, saved, onToggleSave }: Props) {
  const freshness = jobFreshnessBadge(job);

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title} numberOfLines={2}>
            {job.title || 'Pharma vacancy'}
          </Text>
          <Text style={styles.company} numberOfLines={1}>
            {job.company}
          </Text>
        </View>
        <View style={styles.iconRow}>
          <TouchableOpacity
            onPress={() => void shareJob(job)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Share job card"
          >
            <Text style={styles.sharePill}>Share</Text>
          </TouchableOpacity>
          {onToggleSave ? (
            <TouchableOpacity
              onPress={onToggleSave}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel={saved ? 'Remove bookmark' : 'Save job'}
            >
              <Text style={styles.bookmark}>{saved ? '🔖' : '📑'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.metaRow}>
        <Text style={styles.meta} numberOfLines={1}>
          📍 {job.hq || job.state || 'India'}
        </Text>
        {job.division ? (
          <Text style={styles.meta} numberOfLines={1}>
            🏢 {job.division}
          </Text>
        ) : null}
      </View>

      <View style={styles.chipRow}>
        {job.exp ? <Badge label={job.exp} bg={colors.primarySoft} fg={colors.primary} /> : null}
        {job.ctc ? <Badge label={job.ctc} bg="#ECFDF5" fg={colors.whatsappDark} /> : null}
        {job.verified ? <Badge label="✓ Verified" bg={colors.primarySoft} fg={colors.primary} /> : null}
        {job.urgent ? <Badge label="Urgent" bg={colors.amberSoft} fg="#B45309" /> : null}
        <Badge
          label={freshness.label}
          bg={freshness.tone === 'expiry' ? colors.dangerSoft : '#F1F5F9'}
          fg={freshness.tone === 'expiry' ? colors.danger : colors.textMuted}
        />
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          {job.vacancies ? `${job.vacancies} ${job.vacancies === 1 ? 'vacancy' : 'vacancies'}` : 'View details'}
        </Text>
        <Text style={styles.footerCta}>Open →</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start' },
  titleWrap: { flex: 1, paddingRight: 8 },
  title: { fontSize: 16, fontWeight: '800', color: colors.text, lineHeight: 21 },
  company: { marginTop: 2, fontSize: 13.5, fontWeight: '700', color: colors.primary },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bookmark: { fontSize: 18, lineHeight: 22 },
  sharePill: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#0284c7',
    backgroundColor: '#e0f2fe',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    letterSpacing: 0.2,
    overflow: 'hidden',
  },
  metaRow: { marginTop: 8, gap: 2 },
  meta: { fontSize: 12.5, color: colors.textMuted, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  badge: {
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 180,
  },
  badgeText: { fontSize: 11, fontWeight: '800' },
  footer: {
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerText: { fontSize: 12, color: colors.textMuted, fontWeight: '700' },
  footerCta: { fontSize: 12.5, color: colors.primary, fontWeight: '800' },
});
