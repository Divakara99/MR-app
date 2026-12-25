import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/context/auth';
import { useJobs } from '@/context/jobs';
import { isBookmarked, loadBookmarks, saveBookmarks, toggleBookmark } from '@/lib/bookmarks';
import { checkIsAdmin } from '@/lib/admin';
import { showInterstitialAd, showRewardedAd } from '@/lib/ads';
import {
  type DailyAccess,
  type ExtraRevealField,
  type TierInfo,
  FREE_DAILY_JOB_LIMIT,
  emptyDailyAccess,
  getJobAccessKind,
  loadApplied,
  loadDailyAccess,
  loadTierInfo,
  saveApplied,
  saveDailyAccess,
} from '@/lib/reveal';
import { callUrl, jobFreshnessBadge, type Job } from '@/lib/jobs';
import { openExternal } from '@/lib/open';
import { shareJob } from '@/lib/share';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/lib/theme';

type Profile = {
  role: string;
  name: string;
  mobile: string;
  email: string;
  profile?: Record<string, unknown> | null;
};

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

/** Headquarters gets its own row with a small highlight chip. */
const HqRow = ({ value }: { value: string }) =>
  value ? (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>Headquarters</Text>
      <View style={styles.hqChip}>
        <Text style={styles.hqChipText}>📍 {value}</Text>
      </View>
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
  const { session } = useAuth();
  const job = jobs.find((item) => item.id === id);

  const [saved, setSaved] = useState(false);
  const [daily, setDaily] = useState<DailyAccess>(emptyDailyAccess());
  const [tierInfo, setTierInfo] = useState<TierInfo | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [applied, setApplied] = useState<string[]>([]);
  const [adBusy, setAdBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const [access, tier, appliedList, profiles] = await Promise.all([
      loadDailyAccess(),
      loadTierInfo(),
      loadApplied(),
      supabase.rpc('list_auth_profiles_for_current_user'),
    ]);
    setDaily(access);
    setTierInfo(tier);
    setApplied(appliedList);
    if (Array.isArray(profiles.data) && profiles.data.length > 0) {
      setProfile(profiles.data[0] as Profile);
    }
    if (session?.user.id) {
      setIsAdmin(await checkIsAdmin(session.user.id));
    }
    setReady(true);
  }, [session?.user.id]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const openUrl = (url: string, failMessage: string) => openExternal(url, failMessage);

  if (!job) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <Header title="Job Details" onBack={() => router.back()} />
        <View style={styles.body}>
          {loading || !ready ? (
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

  const index = jobs.findIndex((item) => item.id === job.id);
  const tier = tierInfo?.tier ?? 'free';
  const freeUnlockedCount = jobs
    .slice(0, FREE_DAILY_JOB_LIMIT)
    .filter((j) => daily.revealed.includes(j.id)).length;
  const freeDailyLimitComplete = freeUnlockedCount >= FREE_DAILY_JOB_LIMIT;
  const accessKind = getJobAccessKind(index, tier, isAdmin, freeDailyLimitComplete);

  const revealedNow = daily.revealed.includes(job.id) || isAdmin;
  const extras = daily.extraReveals[job.id] ?? {};
  const companyVisible = accessKind !== 'extra' || revealedNow || Boolean(extras.company);
  const contactVisible = revealedNow || Boolean(extras.phone);

  const recruiterBlocked = profile?.role === 'recruiter';
  const appliedNow = applied.includes(job.id);

  const freshness = jobFreshnessBadge(job);
  const telUrl = contactVisible ? callUrl(job.phone) : '';
  const paragraphs = job.desc
    .split(/\n+|\\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const postedByName = job.postedBy || 'M Divakar Reddy';
  const postedByRole =
    job.postedByRole === 'recruiter'
      ? 'Recruiter'
      : job.postedByRole === 'seeker'
        ? 'Job Seeker'
        : 'Admin';

  const persistDaily = (next: DailyAccess) => {
    setDaily(next);
    void saveDailyAccess(next);
  };

  const grantContact = () => {
    const nextUnlocks = daily.dailyUnlocks + 1;
    persistDaily({
      ...daily,
      revealed: daily.revealed.includes(job.id) ? daily.revealed : [...daily.revealed, job.id],
      paidRevealed: daily.paidRevealed.includes(job.id)
        ? daily.paidRevealed
        : [...daily.paidRevealed, job.id],
      dailyUnlocks: nextUnlocks,
    });
  };

  const grantExtra = (field: ExtraRevealField) => {
    persistDaily({
      ...daily,
      extraReveals: {
        ...daily.extraReveals,
        [job.id]: { ...(daily.extraReveals[job.id] ?? {}), [field]: true },
      },
      paidRevealed:
        field === 'phone' && !daily.paidRevealed.includes(job.id)
          ? [...daily.paidRevealed, job.id]
          : daily.paidRevealed,
    });
  };

  /** PAKKA REAL: free unlock plays a real AdMob rewarded video. No fake video, no sponsored placeholder. */
  const unlockContact = async () => {
    if (revealedNow) return;
    if (recruiterBlocked) {
      Alert.alert('Job Seeker account only', 'Recruiters cannot open hiring contacts. Use the Candidates List instead.');
      return;
    }
    if (accessKind === 'hidden') {
      Alert.alert('Locked', 'Complete today’s 3 Free unlocks to open the 7 extra jobs.');
      return;
    }
    if (isAdmin) {
      grantContact();
      Alert.alert('👑 Admin access', 'Contact revealed — no ad, no unlock used.');
      return;
    }
    if (tier === 'free') {
      setAdBusy(true);
      const result = await showRewardedAd(); // real AdMob rewarded video
      setAdBusy(false);
      if (result !== 'earned') {
        Alert.alert(
          'Real ad not ready',
          'A real rewarded ad could not be shown right now, so no unlock was given. Please try again in a moment.',
        );
        return;
      }
      grantContact();
      const left = Math.max(0, FREE_DAILY_JOB_LIMIT - (freeUnlockedCount + 1));
      Alert.alert(
        'Contact unlocked 🎉',
        left > 0
          ? `${left} Free full-contact unlock${left === 1 ? '' : 's'} left today.`
          : 'Today’s 3 Free unlocks are complete — 7 extra jobs are now open!',
      );
      return;
    }
    // Paid plan: direct reveal inside the daily limit — no ad.
    const limit = tierInfo?.limit ?? 15;
    if (daily.dailyUnlocks >= limit) {
      Alert.alert('Daily limit reached', 'Daily unlock limit reached for your plan. Upgrade for more.');
      return;
    }
    grantContact();
    const left = limit - (daily.dailyUnlocks + 1);
    Alert.alert(
      'Contact revealed!',
      limit === 9999 ? 'Unlimited unlocks on your plan.' : `${left} unlocks left today.`,
    );
  };

  const unlockExtra = async (field: ExtraRevealField) => {
    if (recruiterBlocked) {
      Alert.alert('Job Seeker account only', 'Recruiters cannot open hiring contacts.');
      return;
    }
    if (field === 'company' && companyVisible) return;
    if (field === 'phone' && contactVisible) return;
    if (isAdmin || tier !== 'free') {
      grantExtra(field);
      Alert.alert(
        'Revealed',
        field === 'company' ? 'Company name revealed.' : field === 'phone' ? 'Contact number revealed.' : 'Manager name revealed.',
      );
      return;
    }
    setAdBusy(true);
    const result = await showRewardedAd(); // real AdMob rewarded video
    setAdBusy(false);
    if (result !== 'earned') {
      Alert.alert(
        'Real ad not ready',
        'A real rewarded ad could not be shown right now, so nothing was unlocked. Please try again in a moment.',
      );
      return;
    }
    grantExtra(field);
    Alert.alert(
      'Revealed 🎉',
      field === 'company' ? `Company revealed: ${job.company}` : field === 'phone' ? 'Contact number and email revealed.' : 'Manager name revealed.',
    );
  };

  const buildApplicationMessage = (): string => {
    const p = (profile?.profile ?? {}) as Record<string, string | undefined>;
    const companyLabel = companyVisible ? job.company : job.title;
    const experienceLine =
      p.experienceType === 'fresher'
        ? 'Fresher'
        : [p.totalExperience, p.currentRole ? `at ${p.currentRole}` : '', p.currentCompany]
            .filter(Boolean)
            .join(' ') || '—';
    const locationLine = [p.city, p.state].filter(Boolean).join(', ') || '—';
    const filled = (label: string, value?: string) =>
      value && value.trim() ? `• ${label}: ${value.trim()}` : undefined;
    return [
      `Hi ${job.contactPerson || 'Hiring Team'},`,
      '',
      `I would like to apply for the ${job.title} vacancy at ${companyLabel}${job.hq ? ` (${job.hq})` : ''} posted on Pharma Jobs Sales.`,
      '',
      'Candidate details:',
      `• Name: ${profile?.name || '—'}`,
      `• Mobile: ${profile?.mobile ? `+91 ${profile.mobile}` : '—'}`,
      `• Email: ${profile?.email || '—'}`,
      `• Applied role: ${job.type}`,
      `• Experience: ${experienceLine}`,
      `• Location: ${locationLine}`,
      filled('Qualification', p.qualification),
      filled('Expected package', p.expectedPackage),
      filled('Notice period', p.noticePeriod),
      filled('Skills', p.skills),
      '',
      '📱 Source: Pharma Jobs Sales app (in.pharmajobssales.app)',
      'Since 2026 • The MR to NSM Jobs Network',
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  };

  const finishApply = (channel: 'auto' | 'whatsapp' | 'mail' = 'auto') => {
    const next = applied.includes(job.id) ? applied : [...applied, job.id];
    setApplied(next);
    void saveApplied(next);
    const companyLabel = companyVisible ? job.company : job.title;
    const message = buildApplicationMessage();
    const subject = `Job application: ${profile?.name || 'Candidate'} — ${job.title} at ${companyLabel}`;
    const digits = job.phone.replace(/\D/g, '');
    const waDigits = digits.length === 10 ? `91${digits}` : digits;
    const hasWa = waDigits.length >= 11;
    const hasMail = Boolean(job.email);

    const openWhatsApp = () => {
      if (Platform.OS === 'web') {
        openUrl(
          `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`,
          'WhatsApp could not open here.',
        );
        return;
      }
      // Direct WhatsApp app deep-link first (chat opens with your profile
      // filled in); browser wa.me as fallback. Nothing sends until you tap
      // Send inside WhatsApp.
      Linking.openURL(
        `whatsapp://send?phone=${waDigits}&text=${encodeURIComponent(message)}`,
      ).catch(() =>
        openUrl(
          `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`,
          'WhatsApp is not installed or could not open.',
        ),
      );
    };
    const openEmail = () => {
      openUrl(
        `mailto:${job.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`,
        'No email app available on this device.',
      );
    };

    if (!hasWa && !hasMail) {
      Alert.alert('Applied successfully ✅', `${companyLabel} — recruiter will contact you within 24h.`);
      return;
    }

    if (channel === 'whatsapp') {
      if (hasWa) openWhatsApp();
      else Alert.alert('No WhatsApp number', 'This vacancy has no WhatsApp contact — use Apply via Mail instead.');
      return;
    }
    if (channel === 'mail') {
      if (hasMail) openEmail();
      else Alert.alert('No email address', 'This vacancy has no email contact listed.');
      return;
    }

    // Pick the app: it OPENS with your candidate profile + source app
    // details prefilled. Only you tap Send inside that app.
    const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (hasWa) buttons.push({ text: 'WhatsApp 💬', onPress: openWhatsApp });
    if (hasMail) buttons.push({ text: 'Email 📧', onPress: openEmail });
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(
      'Send your application ✅',
      `${companyLabel} — your profile and source details are filled in. The app opens; just tap Send.`,
      buttons,
    );
  };

  /** Apply plays ONE real AdMob interstitial for every plan, then hands off. */
  const onApply = async (channel: 'auto' | 'whatsapp' | 'mail' = 'auto') => {
    if (recruiterBlocked) {
      Alert.alert('Job Seeker account only', 'Login with your Job Seeker account to apply — your filled profile goes with the application.');
      return;
    }
    if (appliedNow) {
      Alert.alert('Already applied ✅', 'You have already applied to this vacancy.');
      return;
    }
    if (accessKind === 'hidden') {
      Alert.alert('Locked', 'This job opens after today’s Free access step is complete.');
      return;
    }
    if (!contactVisible) {
      // Applying requires the hiring contact to be revealed first.
      Alert.alert(
        'Reveal contact first',
        'You can apply only after the hiring contact is revealed — this keeps applications genuine.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: tier === 'free' ? 'Watch Real Ad & Reveal' : 'Reveal Contact',
            onPress: () => void unlockContact(),
          },
        ],
      );
      return;
    }
    setApplyBusy(true);
    const ad = await showInterstitialAd(); // real AdMob interstitial
    setApplyBusy(false);
    finishApply(channel);
    if (ad !== 'shown') {
      // Real ad could not serve (preview/no fill) — apply still completes;
      // unlock NEVER falls back like this (rewarded must be earned).
      const channelLabel = channel === 'mail' ? 'email' : 'application';
      Alert.alert('Applied ✅', `Opening your ${channelLabel} now.`);
    }
  };

  const unlockBtnLabel = adBusy
    ? 'Loading real ad…'
    : tier === 'free'
      ? '🔓 Unlock Contact — Watch Real Ad'
      : '🔓 Unlock Contact (included in your plan)';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Header
        title="Job Details"
        onBack={() => router.back()}
        rightLabel={saved ? '🔖' : '📑'}
        onRight={onToggleSave}
        onShare={() => void shareJob(job)}
      />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>{job.title || 'Pharma vacancy'}</Text>
          {companyVisible ? (
            <Text style={styles.heroCompany}>{job.company}</Text>
          ) : (
            <View style={styles.lockedCompany}>
              <Text style={styles.lockedCompanyText}>🔒 Company hidden</Text>
              <TouchableOpacity
                disabled={adBusy}
                onPress={() => void unlockExtra('company')}
                style={styles.miniUnlock}
              >
                <Text style={styles.miniUnlockText}>
                  {adBusy ? '…' : tier === 'free' ? 'Watch real ad' : 'Unlock'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.pillRow}>
            {job.verified ? <Pill label="✓ Verified" bg="rgba(255,255,255,0.2)" fg={colors.white} /> : null}
            {job.urgent ? <Pill label="Urgent" bg={colors.amber} fg="#7C2D12" /> : null}
            {job.hot ? <Pill label="Hot" bg={colors.danger} fg={colors.white} /> : null}
            <Pill label={freshness.label} bg="rgba(255,255,255,0.2)" fg={colors.white} />
          </View>
        </View>

        <Section title="Job Overview">
          <MetaRow label="City" value={job.hq.split(' - ')[0].trim()} />
          <HqRow value={job.hq} />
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
            {paragraphs.map((line, index2) => (
              <Text key={index2} style={styles.para}>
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

        {/* CONTACT — locked behind REAL AdMob rewarded ad for Free users */}
        <Section title="Hiring Contact">
          {accessKind === 'hidden' && !contactVisible ? (
            <View style={styles.lockBox}>
              <Text style={styles.lockEmoji}>🔒</Text>
              <Text style={styles.lockTitle}>Today’s Free access step first</Text>
              <Text style={styles.lockText}>
                Complete today’s 3 Free full-contact unlocks to open the 7 extra jobs.
              </Text>
            </View>
          ) : contactVisible ? (
            <>
              {job.contactPerson ? (
                <MetaRow label="Contact Person" value={job.contactPerson} />
              ) : null}
              <MetaRow label="Phone" value={job.phone} />
              <MetaRow label="Email" value={job.email} />
              <View style={styles.contactBtns}>
                {telUrl ? (
                  <TouchableOpacity
                    style={styles.callBtn}
                    onPress={() => openUrl(telUrl, 'No dialer available on this device.')}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.callBtnText}>📞 Call HR</Text>
                  </TouchableOpacity>
                ) : null}
                {job.phone ? (
                  <TouchableOpacity
                    style={styles.waBtn}
                    onPress={() =>
                      openUrl(
                        `https://wa.me/91${job.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                          `Hi ${job.contactPerson || 'Hiring Team'}, I saw your ${job.title} vacancy on Pharma Jobs Sales and would like to apply.`,
                        )}`,
                        'WhatsApp is not installed or could not open.',
                      )
                    }
                    activeOpacity={0.85}
                  >
                    <Text style={styles.waBtnText}>💬 WhatsApp</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={styles.contactHint}>Direct contact — unlocked on your account today.</Text>
            </>
          ) : (
            <View style={styles.lockBox}>
              <Text style={styles.lockEmoji}>🔒</Text>
              <Text style={styles.lockTitle}>Hiring contact locked</Text>
              <Text style={styles.lockText}>
                {tier === 'free'
                  ? `Watch ONE real rewarded ad to open phone & email. ${Math.max(0, FREE_DAILY_JOB_LIMIT - freeUnlockedCount)}/3 Free unlocks left today.`
                  : 'Direct contact reveals are included with your plan.'}
              </Text>
              <TouchableOpacity
                disabled={adBusy}
                onPress={() => void unlockContact()}
                style={[styles.unlockBtn, adBusy && { opacity: 0.6 }]}
                activeOpacity={0.85}
              >
                {adBusy ? <ActivityIndicator color="#fff" /> : null}
                <Text style={styles.unlockBtnText}>{unlockBtnLabel}</Text>
              </TouchableOpacity>
              <Text style={styles.realAdNote}>Real AdMob rewarded video — no sponsored fake video.</Text>
            </View>
          )}
        </Section>

        {/* APPLY — one real AdMob interstitial for every plan */}
        <Section title="Apply">
          <TouchableOpacity
            disabled={applyBusy || appliedNow}
            onPress={() => void onApply()}
            style={[
              styles.applyBtn,
              appliedNow && styles.applyBtnDone,
              applyBusy && { opacity: 0.7 },
            ]}
            activeOpacity={0.85}
          >
            {applyBusy ? <ActivityIndicator color="#fff" /> : null}
            <Text style={styles.applyBtnText}>
              {appliedNow ? '✓ Applied' : applyBusy ? 'Preparing real ad…' : 'Apply Now'}
            </Text>
          </TouchableOpacity>
          {job.email ? (
            <TouchableOpacity
              disabled={applyBusy || appliedNow}
              onPress={() => void onApply('mail')}
              style={[styles.applyMailBtn, applyBusy && { opacity: 0.7 }]}
              activeOpacity={0.85}
            >
              <Text style={styles.applyMailBtnText}>📧 Apply via Mail</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.contactHint}>
            {appliedNow
              ? 'Your details were handed off to the recruiter.'
              : contactVisible
                ? 'Contact revealed — your filled profile goes with the application. One real ad plays first.'
                : 'Reveal the hiring contact first, then Apply opens WhatsApp or email (Apply via Mail) with your profile filled.'}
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

        <Text style={styles.postedBy}>
          Posted by {postedByName} • {postedByRole}
        </Text>
        <Text style={styles.postedBy}>
          {freeUnlockedCount}/{FREE_DAILY_JOB_LIMIT} Free unlocks today
          {tier !== 'free' ? ` • ${tier === 'pro' ? 'Pro' : 'Starter'} plan active` : ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({
  title,
  onBack,
  rightLabel,
  onRight,
  onShare,
}: {
  title: string;
  onBack: () => void;
  rightLabel?: string;
  onRight?: () => void;
  onShare?: () => void;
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
      <View style={styles.headerActions}>
        {onShare ? (
          <TouchableOpacity
            onPress={onShare}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.headerBtnAuto}
            accessibilityLabel="Share this job"
          >
            <Text style={styles.headerSharePill}>Share</Text>
          </TouchableOpacity>
        ) : null}
        {rightLabel ? (
          <TouchableOpacity
            onPress={onRight}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.headerBtn}
            accessibilityLabel="Toggle bookmark"
          >
            <Text style={styles.headerBookmark}>{rightLabel}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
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
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerBtnAuto: { minWidth: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerBack: { fontSize: 32, color: colors.white, fontWeight: '700', marginTop: -4 },
  headerBookmark: { fontSize: 18 },
  headerSharePill: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0284c7',
    backgroundColor: '#e0f2fe',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16.5, fontWeight: '900', color: colors.white },
  body: { padding: 16, paddingBottom: 36 },
  heroCard: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 18, marginBottom: 14 },
  heroTitle: { fontSize: 20, fontWeight: '900', color: colors.white, lineHeight: 26 },
  heroCompany: { marginTop: 4, fontSize: 15, fontWeight: '800', color: '#BBD9F2' },
  lockedCompany: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(15,23,42,0.35)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignSelf: 'flex-start',
  },
  lockedCompanyText: { color: '#FDE68A', fontSize: 13, fontWeight: '800' },
  miniUnlock: { backgroundColor: colors.amber, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  miniUnlockText: { color: '#422006', fontSize: 11, fontWeight: '900' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  pillRowDark: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pill: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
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
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#E2E8F0',
    gap: 12,
  },
  metaLabel: { fontSize: 13, color: '#334155', fontWeight: '900', flex: 1 },
  metaValue: { fontSize: 13.5, color: colors.text, fontWeight: '900', flex: 1.4, textAlign: 'right' },
  hqChip: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    flexShrink: 1,
  },
  hqChipText: { fontSize: 12.5, fontWeight: '900', color: '#92400E', textAlign: 'right' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  para: { fontSize: 14, color: '#334155', lineHeight: 21.5, marginBottom: 6, fontWeight: '500' },
  lockBox: { alignItems: 'center', gap: 6, paddingVertical: 8 },
  lockEmoji: { fontSize: 34 },
  lockTitle: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  lockText: { fontSize: 13, color: '#64748B', textAlign: 'center', lineHeight: 19, fontWeight: '600' },
  unlockBtn: {
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#0A4D8C',
    borderRadius: 999,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  unlockBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  realAdNote: { fontSize: 11, color: '#94A3B8', fontWeight: '700', marginTop: 2 },
  contactBtns: { flexDirection: 'row', gap: 10, marginTop: 12 },
  callBtn: {
    flex: 1,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.xl,
    paddingVertical: 13,
    alignItems: 'center',
  },
  callBtnText: { color: colors.primary, fontSize: 14.5, fontWeight: '900' },
  waBtn: {
    flex: 1,
    backgroundColor: colors.whatsapp,
    borderRadius: radius.xl,
    paddingVertical: 13,
    alignItems: 'center',
  },
  waBtnText: { color: colors.white, fontSize: 14.5, fontWeight: '900' },
  applyBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#0284c7',
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnDone: { backgroundColor: '#059669' },
  applyBtnText: { color: '#fff', fontSize: 16, fontWeight: '900' },
  applyMailBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: '#0284c7',
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  applyMailBtnText: { color: '#0284c7', fontSize: 16, fontWeight: '900' },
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
