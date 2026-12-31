import { useLocalSearchParams, useRouter } from 'expo-router';
import { pickSeekerAccount, profileStatus } from '@/lib/profile';
import {
  greetSir,
  mailtoUrl,
  mobileDigits,
  seekerEmailSubject,
  seekerToHrMessage,
  waUrl,
} from '@/lib/contact';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookmarkButton } from '@/components/BookmarkIcon';
import { BannerAd } from '@/components/BannerAd';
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
  loadDailyAccess,
  loadTierInfo,
  saveDailyAccess,
} from '@/lib/reveal';
import {
  loadAppliedMap,
  recordApplicationChannel,
  type AppliedMap,
} from '@/lib/applications';
import { callUrl, fmtPostedDate, jobFreshnessBadge, type Job } from '@/lib/jobs';
import { openExternal } from '@/lib/open';
import { shareJob } from '@/lib/share';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/lib/theme';
import { sheetBottomRoom } from '@/lib/layout';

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

const Pill = ({ label, bg, fg }: { label: string; bg: string; fg: string }) => (  <View style={[styles.pill, { backgroundColor: bg }]}>
    <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
  </View>
);


/* ── Apply handoff helpers ────────────────────────────────────────────── */

/** Play Store link attached to every application. */
const APP_PLAY_LINK = 'https://play.google.com/store/apps/details?id=in.pharmajobssales.app';

const MONTH_LBL = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
type YM = { y: number; m: number };

const parseMY = (s: unknown): YM | null => {
  const t = String(s ?? '').trim();
  let mm = /^(\d{1,2})[/\-.](\d{4})$/.exec(t); // MM/YYYY
  if (mm) {
    const m = Number(mm[1]); const y = Number(mm[2]);
    if (m >= 1 && m <= 12 && y >= 1950 && y <= 2100) return { y, m };
  }
  mm = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(t); // YYYY-MM(-DD)
  if (mm) {
    const y = Number(mm[1]); const m = Number(mm[2]);
    if (m >= 1 && m <= 12 && y >= 1950 && y <= 2100) return { y, m };
  }
  return null;
};

const fmtMY = (s: unknown): string => {
  const ym = parseMY(s);
  return ym ? `${MONTH_LBL[ym.m - 1]} ${ym.y}` : String(s ?? '').trim() || '—';
};

const monthDiffIncl = (a: YM, b: YM): number => (b.y - a.y) * 12 + (b.m - a.m) + 1;

const durLabel = (n: number): string => {
  if (!n || n < 1) return '—';
  const y = Math.floor(n / 12);
  const r = n % 12;
  const parts: string[] = [];
  if (y) parts.push(`${y} ${y === 1 ? 'yr' : 'yrs'}`);
  if (r) parts.push(`${r} ${r === 1 ? 'mo' : 'mos'}`);
  return parts.join(' ');
};

const ageFromIso = (iso: string): number | null => {
  const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!mm) return null;
  const d = new Date(Number(mm[1]), Number(mm[2]) - 1, Number(mm[3]));
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
};

type ProfileLike = { name?: string; mobile?: string; email?: string; profile?: Record<string, unknown> | null } | null;

/**
 * Required My-Profile fields the candidate must fill before applying — driven by
 * the SAME engine the Profile screen shows, so what a member is told they are
 * missing is exactly what blocks an application.
 */
const missingProfileFields = (profile: ProfileLike): string[] => {
  if (!profile) return ['sign in first'];
  return profileStatus(profile.profile, {
    name: profile.name,
    mobile: profile.mobile,
    email: profile.email,
  }).blockingGaps.map((gap) => gap.label);
};

export default function JobDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { jobs, loading } = useJobs();
  const { session, role } = useAuth();
  const job = jobs.find((item) => item.id === id);

  const [saved, setSaved] = useState(false);
  const [daily, setDaily] = useState<DailyAccess>(emptyDailyAccess());
  const [tierInfo, setTierInfo] = useState<TierInfo | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [appliedMap, setAppliedMap] = useState<AppliedMap>({});
  const [adBusy, setAdBusy] = useState(false);
  // A reveal earned moments ago is true for THIS interaction even though the state above
  // has not re-rendered yet — without it, "Watch Ad to Reveal & Apply" would need two taps.
  const revealedRef = useRef(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  // Recruiter view data (owner fix 3): the recruiter's own request/candidate counts,
  // loaded only when a recruiter opens the page.
  const [hasRecruiterAccount, setHasRecruiterAccount] = useState(false);
  const [recruiterStats, setRecruiterStats] = useState<{ requests: number; candidates: number } | null>(null);
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const [access, tier, appliedList, profiles] = await Promise.all([
      loadDailyAccess(),
      loadTierInfo(),
      loadAppliedMap(),
      supabase.rpc('list_auth_profiles_for_current_user'),
    ]);
    setDaily(access);
    setTierInfo(tier);
    setAppliedMap(appliedList);
    const rows = Array.isArray(profiles.data) ? (profiles.data as Profile[]) : [];
    if (rows.length > 0) {
      // An auth user can hold more than one account row. The Job Seeker row is the one
      // whose profile gates applying, so evaluate THAT one (pickSeekerAccount falls back
      // to the first row for a Recruiter-only member, which keeps owner detection
      // working for their own vacancies).
      setProfile(pickSeekerAccount(rows) ?? rows[0]);
    }
    setHasRecruiterAccount(rows.some((r) => r && r.role === 'recruiter'));
    if (session?.user.id) {
      setIsAdmin(await checkIsAdmin(session.user.id));
    }
    setReady(true);
  }, [session?.user.id]);

  /**
   * Recruiter panels (owner fix 3): the numbers a recruiter is shown are ones the app
   * already owns — their own contact requests and the anonymous candidate pool. Both
   * come from existing recruiter RPCs, and a failure simply leaves the panel without a
   * count rather than showing a wrong one.
   */
  const loadRecruiterStats = useCallback(async () => {
    const [reqs, cands] = await Promise.allSettled([
      supabase.rpc('list_recruiter_contact_requests'),
      supabase.rpc('list_anonymous_candidate_profiles'),
    ]);
    const len = (r: PromiseSettledResult<unknown>) => {
      const data = r.status === 'fulfilled' ? (r.value as { data?: unknown[] }).data : undefined;
      return Array.isArray(data) ? data.length : null;
    };
    const requests = len(reqs);
    const candidates = len(cands);
    if (requests === null && candidates === null) return;
    setRecruiterStats({ requests: requests ?? 0, candidates: candidates ?? 0 });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (role !== 'recruiter') return;
    void loadRecruiterStats();
  }, [role, loadRecruiterStats]);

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

  // Owner ask: a recruiter must never be locked out of a vacancy THEY posted —
  // the hiring contact on it is their own. Ownership is read from the signed-in member's
  // mobile/email against the job's phone/email (the same identity rule the server uses
  // to match a submission to its poster), never from the role.
  const ownerDigits = (profile?.mobile ?? '').replace(/[^0-9]/g, '').slice(-10);
  const jobDigits = (job.phone ?? '').replace(/[^0-9]/g, '');
  const isOwner =
    (ownerDigits.length === 10 && jobDigits.length >= 10 && jobDigits.slice(-10) === ownerDigits) ||
    (!!profile?.email && !!job.email && profile.email.trim().toLowerCase() === job.email.trim().toLowerCase());

  const revealedNow = daily.revealed.includes(job.id) || isAdmin || isOwner;
  const extras = daily.extraReveals[job.id] ?? {};
  const companyVisible = accessKind !== 'extra' || revealedNow || isOwner || Boolean(extras.company);
  const contactVisible = revealedNow || isOwner || Boolean(extras.phone);
  // Rendering uses the state; a continuation started inside the same tap also honours the
  // reveal recorded in the ref.
  const contactReady = contactVisible || revealedRef.current;

  // The signed-in member role is authoritative (the gate-free sign-in resolves it before
  // any screen renders); the account rows are only a fallback while it is unknown.
  const isRecruiterView =
    role === 'recruiter' || (role == null && (profile?.role === 'recruiter' || hasRecruiterAccount));
  const recruiterBlocked = isRecruiterView;
  // Owner fix 2: applying is only possible AFTER the hiring contact has been revealed —
  // by a real rewarded ad, or by the plan's included reveals. 'locked' means today's
  // free route cannot open this job at all, so the plan upgrade is the honest answer.
  const applyState: 'ready' | 'reveal' | 'locked' = contactVisible
    ? 'ready'
    : accessKind === 'hidden'
      ? 'locked'
      : 'reveal';
  const appliedCh = appliedMap[job.id] ?? {};
  const appliedWa = Boolean(appliedCh.whatsapp);
  const appliedMail = Boolean(appliedCh.email);
  const appliedAny = appliedWa || appliedMail;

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
    revealedRef.current = true;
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
  const unlockContact = async (afterRevealed?: () => void) => {
    if (revealedNow) return;
    if (recruiterBlocked) {
      Alert.alert('Job Seeker account only', 'Recruiters cannot open hiring contacts. Use the Candidates List instead.');
      return;
    }
    if (accessKind === 'hidden') {
      Alert.alert(
        'Reveal used up for this job today',
        'Free accounts open 3 full contacts a day before the 7 extra jobs unlock. A Starter or Pro plan reveals direct contacts on every job — no ad, no waiting until tomorrow.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Upgrade Plan', onPress: () => router.push('/(tabs)/plans') },
        ],
      );
      return;
    }
    if (isAdmin) {
      grantContact();
      if (afterRevealed) {
        afterRevealed();
        return;
      }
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
      if (afterRevealed) {
        // The tap was "Watch Ad to Reveal & Apply" — keep going into the application.
        afterRevealed();
        return;
      }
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
    if (afterRevealed) {
      afterRevealed();
      return;
    }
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
    const p = (profile?.profile ?? {}) as Record<string, unknown>;
    const txt = (v: unknown) => String(v ?? '').trim();
    const companyLabel = companyVisible ? job.company : job.title;
    const isExp = txt(p.experienceType) === 'experienced';
    const edu = Array.isArray(p.education) ? (p.education as Array<Record<string, unknown>>) : [];
    const prev = Array.isArray(p.experience) ? (p.experience as Array<Record<string, unknown>>) : [];
    const locationLine = [txt(p.city), txt(p.state)].filter(Boolean).join(', ') || '—';
    const filled = (label: string, value?: string) =>
      value && value.trim() ? `• ${label}: ${value.trim()}` : undefined;

    const lines: (string | undefined)[] = [
      // "Dear Santhosh Sir," when the vacancy names a contact person,
      // "Dear Sir/Madam," when it does not.
      greetSir(job.contactPerson),
      '',
      `I am writing to apply for the ${job.title} position at ${companyLabel}${job.hq ? ` (${job.hq})` : ''} posted on Pharma Jobs Sales. I would be grateful if you would consider my application; my full details are below.`,
      '',
      'Candidate details:',
      `• Name: ${profile?.name || '—'}`,
      `• Mobile: ${profile?.mobile ? `+91 ${profile.mobile}` : '—'}`,
      `• Email: ${profile?.email || '—'}`,
      `• Applied role: ${job.type}`,
    ];

    // Only total experience is sent. Current role/company, Preferred HQ,
    // two-wheeler and languages stay private in the profile — the employer
    // asked for them to be left out of the WhatsApp / email application.
    if (isExp) {
      lines.push(`• Experience: ${txt(p.totalExperience) || '—'}`);
    } else {
      lines.push('• Experience: Fresher');
    }

    lines.push(`• Location: ${locationLine}`);
    const dobIso = txt(p.dob);
    if (dobIso) {
      const age = ageFromIso(dobIso);
      lines.push(`• Age: ${age !== null ? `${age} yrs` : '—'} (DOB: ${dobIso.split('-').reverse().join('/')})`);
    }
    if (txt(p.gender)) lines.push(`• Gender: ${txt(p.gender)}`);
    if (txt(p.willingToRelocate)) lines.push(`• Willing to relocate: ${txt(p.willingToRelocate)}`);
    lines.push(
      filled('Qualification', txt(p.qualification) || undefined),
      filled('Expected package', txt(p.expectedPackage) || undefined),
      filled('Notice period', txt(p.noticePeriod) || undefined),
      filled('Skills', txt(p.skills) || undefined),
    );

    if (edu.length > 0) {
      lines.push('', 'Education:');
      for (const e of edu) {
        const head = [txt(e.detail) || txt(e.level) || 'Education', txt(e.college)].filter(Boolean).join(' — ');
        const meta = [txt(e.year), txt(e.percentage) ? `${txt(e.percentage)}%` : ''].filter(Boolean).join(', ');
        lines.push(`• ${head}${meta ? ` (${meta})` : ''}`);
      }
    }

    if (prev.length > 0) {
      lines.push('', 'Previous experience:');
      for (const e of prev) {
        const s = parseMY(e.start);
        const en = parseMY(e.end);
        const n = s && en ? monthDiffIncl(s, en) : 0;
        lines.push(
          `• ${txt(e.role) || '—'} at ${txt(e.company) || '—'} (${fmtMY(e.start)} – ${fmtMY(e.end)}${n >= 1 ? ` · ${durLabel(n)}` : ''})`,
        );
      }
    }

    lines.push(
      '',
      '📱 Sent from the Pharma Jobs Sales app',
      `📲 ${APP_PLAY_LINK}`,
      'Since 2026 • The MR to NSM Jobs Network',
    );

    return lines.filter((line) => line !== undefined).join('\n');
  };

  const markApplied = (channel: 'whatsapp' | 'email') => {
    void recordApplicationChannel(appliedMap, job.id, channel).then(setAppliedMap);
  };

  const openWhatsApp = () => {
    const message = buildApplicationMessage();
    const waDigits = `91${mobileDigits(job.phone)}`;
    if (Platform.OS === 'web') {
      openUrl(waUrl(job.phone, message), 'WhatsApp could not open here.');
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
    const companyLabel = companyVisible ? job.company : job.title;
    openUrl(
      mailtoUrl(
        job.email,
        seekerEmailSubject({
          candidateName: profile?.name,
          jobTitle: job.title,
          company: companyVisible ? job.company : null,
        }),
        buildApplicationMessage(),
      ),
      'No email app available on this device.',
    );
  };

  const companyLabelText = companyVisible ? job.company : job.title;

  /** Apply plays ONE real AdMob interstitial for every plan, then hands off. */
  const onApply = async (channel: 'auto' | 'whatsapp' | 'mail' = 'auto') => {
    if (recruiterBlocked) {
      Alert.alert('Job Seeker account only', 'Login with your Job Seeker account to apply — your filled profile goes with the application.');
      return;
    }
    // Applying again is allowed — channels are tracked separately, so a
    // WhatsApp application does not block an Email application (and either
    // can be re-sent).
    // Required profile details must be filled in My Profile before applying.
    const missing = missingProfileFields(profile);
    if (missing.length > 0) {
      Alert.alert(
        'Complete your profile first',
        `Recruiters only shortlist complete profiles. Please add: ${missing.join(', ')}.`,
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Complete Profile', onPress: () => router.push('/my-profile') },
        ],
      );
      return;
    }
    if (accessKind === 'hidden' && !contactReady) {
      // Free route exhausted — the honest next step is a plan, not a dead message.
      Alert.alert(
        'Apply is locked on this job',
        'Free accounts open 3 full contacts a day before the 7 extra jobs unlock. A Starter or Pro plan reveals direct contacts on every job — and Apply opens the moment the contact is revealed.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Upgrade Plan', onPress: () => router.push('/(tabs)/plans') },
        ],
      );
      return;
    }
    if (!contactReady) {
      // Applying requires the hiring contact to be revealed first — and this prompt IS
      // the way to do it (real rewarded ad, or the plan's included reveal), so the
      // member is never left on a dead message.
      Alert.alert(
        'Reveal the contact before applying',
        tier === 'free'
          ? `Apply opens once the hiring contact is revealed — watch ONE real rewarded ad and your application goes straight through. ${Math.max(0, FREE_DAILY_JOB_LIMIT - freeUnlockedCount)}/3 Free unlocks left today.`
          : 'Apply opens once the hiring contact is revealed — your plan includes direct reveals, no ad needed.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Upgrade Plan', onPress: () => router.push('/(tabs)/plans') },
          {
            text: tier === 'free' ? 'Watch Real Ad & Reveal' : 'Reveal Contact',
            onPress: () => void unlockContact(() => void onApply(channel)),
          },
        ],
      );
      return;
    }
    setApplyBusy(true);
    const ad = await showInterstitialAd(); // real AdMob interstitial
    setApplyBusy(false);

    const digits = job.phone.replace(/\D/g, '');
    const waDigits = digits.length === 10 ? `91${digits}` : digits;
    const hasWa = waDigits.length >= 11;
    const hasMail = Boolean(job.email);

    if (channel === 'mail') {
      if (hasMail) {
        markApplied('email');
        openEmail();
      } else {
        Alert.alert('No email address', 'This vacancy has no email contact listed.');
      }
      return;
    }
    if (channel === 'whatsapp') {
      if (hasWa) {
        markApplied('whatsapp');
        openWhatsApp();
      } else {
        Alert.alert('No WhatsApp number', 'This vacancy has no WhatsApp contact — use Gmail / email instead.');
      }
      return;
    }
    // Apply Now: handoff chooser — WhatsApp or Gmail, prefilled either way.
    if (!hasWa && !hasMail) {
      Alert.alert('Applied successfully ✅', `${companyLabelText} — recruiter will contact you within 24h.`);
      return;
    }
    if (hasWa !== hasMail) {
      // Only one channel exists on this vacancy — open it directly.
      if (hasWa) {
        markApplied('whatsapp');
        openWhatsApp();
      } else {
        markApplied('email');
        openEmail();
      }
      if (ad !== 'shown') {
        // Real ad could not serve (preview/no fill) — apply still completes;
        // unlock NEVER falls back like this (rewarded must be earned).
        Alert.alert('Applied ✅', 'Opening your application now.');
      }
      return;
    }
    setSendOpen(true);
  };

  /**
   * The Apply CTA while the contact is still hidden: reveal first, then apply — the same
   * rewarded-ad / plan routes the Contact section uses, so there is no second thing to
   * discover. When today's free route cannot open this job at all, the honest next step
   * is the plan screen instead of a dead button.
   */
  const revealThenApply = () => {
    if (accessKind === 'hidden') {
      Alert.alert(
        'Complete today’s Free unlocks first',
        'Free accounts open 3 full contacts a day before the 7 extra jobs unlock. A Starter or Pro plan reveals direct contacts on every job instead.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Upgrade Plan', onPress: () => router.push('/(tabs)/plans') },
        ],
      );
      return;
    }
    void unlockContact(() => void onApply());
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
        rightElement={
          isRecruiterView ? undefined : <BookmarkButton saved={saved} onPress={onToggleSave} />
        }
        onShare={() => void shareJob(job)}
      />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/* Admin owns every posting: open this same record in the editor. */}
        {role === 'admin' ? (
          <TouchableOpacity
            style={styles.adminEditBar}
            activeOpacity={0.85}
            onPress={() => router.push({ pathname: '/admin/post', params: { edit: job.id } })}
          >
            <Text style={styles.adminEditIcon}>✏️</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.adminEditTitle}>Admin: edit this vacancy</Text>
              <Text style={styles.adminEditSub}>Change any field and save — the feed updates instantly.</Text>
            </View>
            <Text style={styles.adminEditCta}>Edit ›</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>{job.title || 'Pharma vacancy'}</Text>
          {companyVisible || isRecruiterView ? (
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
          <MetaRow label="Posted" value={fmtPostedDate(job) || "—"} />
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

        {/* ── RECRUITER VIEW (owner fix 3) ─────────────────────────────────────────
            Recruiters post vacancies, they do not apply to them. A recruiter opening a
            job therefore gets their own listing status, their own request counts and
            their own actions — never the Apply / Reveal-contact / plan CTA a Job Seeker
            sees. Nothing here touches the seeker flow, which renders untouched below. */}
        {isRecruiterView ? (
          <Section title={isOwner ? 'Your vacancy' : 'Recruiter view'}>
            {isOwner ? (
              <>
                <View style={styles.recStatusRow}>
                  <View style={[styles.recStatusChip, job.verified ? styles.recStatusLive : styles.recStatusPending]}>
                    <Text style={styles.recStatusText}>{job.verified ? '● LIVE' : '● PENDING'}</Text>
                  </View>
                  <Text style={styles.recStatusNote}>
                    {job.verified
                      ? 'Published — Job Seekers can see and apply to this listing.'
                      : 'Waiting for Admin approval by M Divakar Reddy — Job Seekers cannot see it yet.'}
                  </Text>
                </View>
                {job.posted === 'Pending approval' || !job.verified ? null : (
                  <MetaRow label="Posted" value={fmtPostedDate(job) || '—'} />
                )}
                <MetaRow label="Openings" value={job.vacancies ? String(job.vacancies) : ''} />
                <MetaRow label="Your contact requests" value={recruiterStats ? `${recruiterStats.requests} sent` : ''} />
                <MetaRow label="Anonymous candidates" value={recruiterStats ? `${recruiterStats.candidates} in the pool` : ''} />
                <Text style={styles.recFoot}>
                  Applications reach you directly on the phone and email you listed — the app does not
                  sit between you and the candidate, so there is no applicant count to inflate.
                </Text>
                <View style={styles.recActions}>
                  <TouchableOpacity
                    style={styles.recBtn}
                    activeOpacity={0.85}
                    testID="recruiter-edit-vacancy"
                    onPress={() =>
                      router.push({ pathname: '/post-vacancy', params: { edit: job.id, collection: 'jobs', live: '1' } })
                    }
                  >
                    <Text style={styles.recBtnText}>✏️ Edit vacancy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.recBtnGhost}
                    activeOpacity={0.85}
                    testID="recruiter-manage-vacancies"
                    onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'live' } })}
                  >
                    <Text style={styles.recBtnGhostText}>🗂 Manage</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.recActions}>
                  <TouchableOpacity
                    style={styles.recBtnGhost}
                    activeOpacity={0.85}
                    onPress={() => router.push('/recruiter-contact-requests')}
                  >
                    <Text style={styles.recBtnGhostText}>🔐 Contact requests</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.recBtnGhost}
                    activeOpacity={0.85}
                    onPress={() => router.push('/candidates')}
                  >
                    <Text style={styles.recBtnGhostText}>👥 Candidates</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={styles.lockBox}>
                <Text style={styles.lockEmoji}>🧾</Text>
                <Text style={styles.lockTitle}>This is another member’s listing</Text>
                <Text style={styles.lockText}>
                  Recruiters post vacancies instead of applying to them, so hiring contacts are not
                  revealed on the recruiter view. Manage your own listings from My Vacancies.
                </Text>
                <TouchableOpacity
                  style={styles.recBtn}
                  activeOpacity={0.85}
                  onPress={() => router.push({ pathname: '/recruiter-vacancies', params: { tab: 'live' } })}
                >
                  <Text style={styles.recBtnText}>🗂 My Vacancies</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.upgradeRow} activeOpacity={0.8} onPress={() => router.push('/post-vacancy')}>
                  <Text style={styles.upgradeText}>➕ Post a new vacancy ›</Text>
                </TouchableOpacity>
              </View>
            )}
          </Section>
        ) : null}

        {/* CONTACT — locked behind REAL AdMob rewarded ad for Free users (Job Seekers only) */}
        {!isRecruiterView ? (
          <>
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
                        waUrl(
                          job.phone,
                          seekerToHrMessage({
                            contactPerson: job.contactPerson,
                            jobTitle: job.title,
                            company: companyVisible ? job.company : null,
                            candidateName: profile?.name,
                          }),
                        ),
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

        {/* APPLY — one real AdMob interstitial for every plan. It only unlocks once the
            hiring contact has been revealed (owner fix 2); the locked CTA runs the same
            rewarded-ad / plan reveal the Contact section offers. */}
        <Section title="Apply">
          {applyState !== 'ready' ? (
            <>
              <TouchableOpacity
                disabled={adBusy}
                onPress={revealThenApply}
                style={[styles.applyBtn, styles.applyBtnLocked, adBusy && { opacity: 0.7 }]}
                activeOpacity={0.85}
                testID="apply-reveal-first"
              >
                {adBusy ? <ActivityIndicator color="#fff" /> : null}
                <Text style={styles.applyBtnText}>
                  {adBusy
                    ? 'Loading real ad…'
                    : applyState === 'locked'
                      ? '🔒 Today’s Free unlocks are used up'
                      : tier === 'free'
                        ? '🔓 Watch Ad to Reveal & Apply'
                        : '🔓 Unlock Contact, then Apply'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.upgradeRow}
                activeOpacity={0.8}
                testID="apply-upgrade-plan"
                onPress={() => router.push('/(tabs)/plans')}
              >
                <Text style={styles.upgradeText}>
                  {applyState === 'locked'
                    ? 'Upgrade Plan — direct contact reveals on every job ›'
                    : 'Or upgrade your plan — direct reveal, no ad needed ›'}
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
          <TouchableOpacity
            disabled={applyBusy}
            onPress={() => void onApply()}
            style={[
              styles.applyBtn,
              appliedAny && styles.applyBtnDone,
              applyBusy && { opacity: 0.7 },
            ]}
            activeOpacity={0.85}
          >
            {applyBusy ? <ActivityIndicator color="#fff" /> : null}
            <Text style={styles.applyBtnText}>
              {appliedWa && appliedMail
                ? '✓ Applied — Send Again'
                : appliedAny
                  ? 'Apply via the Other Channel'
                  : applyBusy
                    ? 'Preparing real ad…'
                    : 'Apply Now'}
            </Text>
          </TouchableOpacity>
          {appliedAny ? (
            <View style={styles.appliedChips}>
              {appliedWa ? (
                <View style={[styles.appliedChip, styles.appliedChipWa]}>
                  <Text style={styles.appliedChipText}>✓ Applied via WhatsApp</Text>
                </View>
              ) : null}
              {appliedMail ? (
                <View style={[styles.appliedChip, styles.appliedChipMail]}>
                  <Text style={styles.appliedChipText}>✓ Applied via Email</Text>
                </View>
              ) : null}
            </View>
          ) : null}
            </>
          )}
          <Text style={styles.contactHint}>
            {contactVisible
              ? 'Contact revealed — tap Apply and choose WhatsApp or Gmail. You can send through BOTH channels; each is tracked separately. One real ad plays first.'
              : 'Apply unlocks as soon as the hiring contact is revealed — this keeps applications genuine and makes sure the recruiter receives your full profile.'}
          </Text>
        </Section>
          </>
        ) : null}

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
        {!isRecruiterView ? (
          <Text style={styles.postedBy}>
            {freeUnlockedCount}/{FREE_DAILY_JOB_LIMIT} Free unlocks today
            {tier !== 'free' ? ` • ${tier === 'pro' ? 'Pro' : 'Starter'} plan active` : ''}
          </Text>
        ) : (
          <Text style={styles.postedBy}>
            Recruiter view • {isOwner ? 'your own listing' : 'another member’s listing'}
          </Text>
        )}

        {/* Real AdMob banner, last in the scroll — never over the Apply CTA. */}
        <BannerAd variant="inline" testID="banner-job-detail" />
      </ScrollView>

      {/* ── Apply handoff chooser: WhatsApp or Gmail ── */}
      <Modal visible={sendOpen} transparent animationType="slide" onRequestClose={() => setSendOpen(false)}>
        <View style={styles.sendWrap}>
          <TouchableOpacity style={styles.sendBackdrop} activeOpacity={1} onPress={() => setSendOpen(false)} />
          <View style={[styles.sendSheet, { paddingBottom: sheetBottomRoom(insets.bottom, 16) }]}>
            <View style={styles.sendHandle} />
            <Text style={styles.sendTitle}>Send your application</Text>
            <Text style={styles.sendSub} numberOfLines={2}>
              Dear Sir/Madam · full profile filled · app link attached · channels tracked separately
            </Text>
            {(() => {
              const digits = job.phone.replace(/\D/g, '');
              const waDigits = digits.length === 10 ? `91${digits}` : digits;
              const hasWa = waDigits.length >= 11;
              if (!hasWa) return null;
              return (
                <TouchableOpacity
                  style={[styles.sendBtn, styles.sendBtnWa]}
                  activeOpacity={0.85}
                  onPress={() => {
                    setSendOpen(false);
                    markApplied('whatsapp');
                    openWhatsApp();
                  }}
                >
                  <Text style={styles.sendBtnWaText}>💬 Send on WhatsApp</Text>
                </TouchableOpacity>
              );
            })()}
            {job.email ? (
              <TouchableOpacity
                style={[styles.sendBtn, styles.sendBtnMail]}
                activeOpacity={0.85}
                onPress={() => {
                  setSendOpen(false);
                  markApplied('email');
                  openEmail();
                }}
              >
                <Text style={styles.sendBtnMailText}>📧 Send on Gmail / Email</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.sendCancel} onPress={() => setSendOpen(false)} activeOpacity={0.85}>
              <Text style={styles.sendCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Header({
  title,
  onBack,
  rightElement,
  onRight,
  onShare,
}: {
  title: string;
  onBack: () => void;
  rightElement?: ReactNode;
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
        {rightElement ? (
          <TouchableOpacity
            onPress={onRight}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={styles.headerBtn}
            accessibilityLabel="Toggle bookmark"
          >
            {rightElement}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  appliedChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  appliedChip: {
    backgroundColor: '#DCFCE7',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  appliedChipWa: { backgroundColor: '#DCFCE7' },
  appliedChipMail: { backgroundColor: '#DBEAFE' },
  appliedChipText: { fontSize: 12, fontWeight: '700', color: '#14532D' },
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
  adminEditBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  adminEditIcon: { fontSize: 18 },
  adminEditTitle: { fontSize: 13.5, fontWeight: '900', color: '#9a3412' },
  adminEditSub: { fontSize: 11.5, color: '#b45309', fontWeight: '600', marginTop: 2 },
  adminEditCta: { fontSize: 12.5, fontWeight: '900', color: '#9a3412' },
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
  applyBtnLocked: { backgroundColor: '#0f172a' },
  upgradeRow: { alignItems: 'center', paddingVertical: 8 },
  upgradeText: { color: colors.primary, fontSize: 12.5, fontWeight: '900' },
  recStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  recStatusChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  recStatusLive: { backgroundColor: '#dcfce7' },
  recStatusPending: { backgroundColor: '#fef3c7' },
  recStatusText: { fontSize: 10.5, fontWeight: '900', color: '#0f172a' },
  recStatusNote: { flex: 1, fontSize: 11.5, fontWeight: '700', color: '#475569', lineHeight: 16 },
  recFoot: { fontSize: 11, fontWeight: '600', color: '#64748b', lineHeight: 16 },
  recActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  recBtn: {
    flex: 1,
    backgroundColor: '#0284c7',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
  },
  recBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
  recBtnGhost: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#0284c7',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
  },
  recBtnGhostText: { color: '#0284c7', fontSize: 12.5, fontWeight: '900' },
  sendWrap: { flex: 1, justifyContent: 'flex-end' },
  sendBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,6,23,0.55)' },
  sendSheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16,
    paddingTop: 10, gap: 10,
  },
  sendHandle: { width: 44, height: 5, borderRadius: 3, backgroundColor: '#cbd5e1', alignSelf: 'center', marginBottom: 4 },
  sendTitle: { fontSize: 17, fontWeight: '900', color: '#0f172a' },
  sendSub: { fontSize: 12.5, color: '#64748b', fontWeight: '600', lineHeight: 17 },
  sendBtn: { borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  sendBtnWa: { backgroundColor: '#16a34a' },
  sendBtnWaText: { color: '#fff', fontSize: 15.5, fontWeight: '900' },
  sendBtnMail: { backgroundColor: '#0284c7' },
  sendBtnMailText: { color: '#fff', fontSize: 15.5, fontWeight: '900' },
  sendCancel: { alignItems: 'center', paddingVertical: 8, marginBottom: 4 },
  sendCancelText: { color: '#64748b', fontWeight: '800', fontSize: 13.5 },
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
