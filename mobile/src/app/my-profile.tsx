import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Briefcase,
  CalendarDays,
  Check,
  GraduationCap,
  Languages,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Trash2,
  User,
} from 'lucide-react-native';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/lib/theme';
import { SheetModal } from '@/components/SheetModal';
import { ChipMulti, Field, InlineSelect, Segmented, ViewRow } from '@/components/ProfileFields';
import {
  type EducationEntry,
  type WorkEntry,
  GENDERS,
  LANGUAGES,
  MARITAL_STATUSES,
  MONTHS,
  formatDobLabel,
  formatDuration,
  formatMonthLabel,
  parseIsoDate,
  sortEducation,
  totalWorkMonths,
  yearOptions,
} from '@/lib/profileHelpers';

const MOBILE_RE = /^[6-9]\d{9}$/;
const YEARS = yearOptions(30);

const EMPTY_EDU: EducationEntry = { degree: '', institution: '', board: '', year: '', percentage: '' };

type WorkDraft = {
  role: string;
  company_name: string;
  division: string;
  hq: string;
  startMonth: string;
  startYear: string;
  endMonth: string;
  endYear: string;
  is_current: boolean;
};

const EMPTY_WORK: WorkDraft = {
  role: '',
  company_name: '',
  division: '',
  hq: '',
  startMonth: '',
  startYear: '',
  endMonth: '',
  endYear: '',
  is_current: false,
};

const ymOf = (month: string, year: string): string => {
  const m = MONTHS.indexOf(month) + 1;
  return `${year}-${String(m).padStart(2, '0')}`;
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Native Alert on device; browser confirm on web (react-native-web Alert is a no-op). */
function confirmDestructive(title: string, message: string, onConfirm: () => void): void {
  if (Platform.OS === 'web') {
    const g = globalThis as { confirm?: (m: string) => boolean };
    if (typeof g.confirm === 'function') {
      if (g.confirm(`${title}\n${message}`)) onConfirm();
      return;
    }
    onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function MyProfileScreen() {
  const { session } = useAuth();
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [memberSince, setMemberSince] = useState('—');
  const [profileJson, setProfileJson] = useState<Record<string, unknown> | null>(null);
  const [experienceType, setExperienceType] = useState<'fresher' | 'experienced'>('fresher');
  const [education, setEducation] = useState<EducationEntry[]>([]);
  const [work, setWork] = useState<WorkEntry[]>([]);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  };
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // ---- Load -------------------------------------------------------------
  useEffect(() => {
    let active = true;
    void supabase
      .rpc('list_auth_profiles_for_current_user')
      .then(
        ({ data }) => {
          if (!active) return;
          if (Array.isArray(data) && data.length > 0) {
            const p = data[0] as {
              name: string; mobile: string; email: string; role: string; created_at: string;
            };
            setName(p.name ?? '');
            setMobile(p.mobile ?? '');
            setEmail(p.email ?? session?.user.email ?? '');
            setRole(p.role ?? '');
            const json = (p as { profile?: Record<string, unknown> }).profile ?? {};
            setProfileJson(json);
            setExperienceType(json.experienceType === 'experienced' ? 'experienced' : 'fresher');
            setEducation(
              sortEducation(
                Array.isArray(json.education)
                  ? (json.education as EducationEntry[]).filter(
                      (e) => e && typeof e === 'object' && typeof (e as EducationEntry).degree === 'string',
                    )
                  : [],
              ),
            );
            setWork(
              Array.isArray(json.work_experience)
                ? (json.work_experience as WorkEntry[]).filter(
                    (w) => w && typeof w === 'object' && typeof (w as WorkEntry).start_date === 'string',
                  )
                : [],
            );
            setMemberSince(
              p.created_at
                ? new Date(p.created_at).toLocaleDateString('en-IN', {
                    day: 'numeric', month: 'short', year: 'numeric',
                  })
                : '—',
            );
          } else {
            setEmail(session?.user.email ?? '');
          }
          setLoading(false);
        },
        () => {
          if (active) setLoading(false);
        },
      );
    return () => {
      active = false;
    };
  }, [session?.user.email]);

  /** Optimistic profile-json save with rollback + toast. */
  const persist = async (patch: Record<string, unknown>, msg: string): Promise<boolean> => {
    const snapshot = profileJson ?? {};
    const next = { ...snapshot, ...patch };
    setProfileJson(next);
    const { error } = await supabase.rpc('update_auth_seeker_profile', { p_profile: next });
    if (error) {
      setProfileJson(snapshot);
      showToast("Couldn't save — changes were undone");
      return false;
    }
    showToast(msg);
    return true;
  };

  const jsonStr = (key: string): string => str((profileJson ?? {})[key]);

  // ---- Experience toggle ------------------------------------------------
  const onToggleType = (label: string) => {
    const next = label === 'Experienced' ? 'experienced' : 'fresher';
    if (next === experienceType) return;
    const prev = experienceType;
    setExperienceType(next as 'fresher' | 'experienced');
    void persist(
      { experienceType: next },
      next === 'fresher' ? 'Switched to Fresher' : 'Switched to Experienced',
    ).then((ok) => {
      if (!ok) setExperienceType(prev);
    });
  };

  // ---- Basic & personal modal ------------------------------------------
  const [basicOpen, setBasicOpen] = useState(false);
  const [basicSaving, setBasicSaving] = useState(false);
  const [basicDraft, setBasicDraft] = useState({
    name: '', mobile: '', bio: '', bioExp: '',
    gender: '', marital: '', dob: '', address: '',
    preferredHq: '', state: '', twoWheeler: '', relocate: '',
    languages: [] as string[],
  });
  const [basicErrors, setBasicErrors] = useState<Record<string, string>>({});

  const openBasic = () => {
    const j = profileJson ?? {};
    setBasicDraft({
      name,
      mobile,
      bio: str(j.bio),
      bioExp: str(j.bioExp),
      gender: str(j.gender),
      marital: str(j.marital_status),
      dob: str(j.dob),
      address: str(j.address),
      preferredHq: str(j.preferredHq),
      state: str(j.state),
      twoWheeler: str(j.twoWheeler),
      relocate: str(j.relocate),
      languages: strList(j.languages),
    });
    setBasicErrors({});
    setBasicOpen(true);
  };

  const saveBasic = async () => {
    const d = basicDraft;
    const errs: Record<string, string> = {};
    if (d.name.trim().length < 3) errs.name = 'Enter your full name (minimum 3 letters).';
    const digits = d.mobile.replace(/\D/g, '');
    if (!MOBILE_RE.test(digits)) errs.mobile = 'Enter a correct 10-digit Indian mobile number.';
    if (d.dob.trim()) {
      if (!parseIsoDate(d.dob)) errs.dob = 'Use YYYY-MM-DD — a real, past date (e.g. 1994-07-29).';
    }
    const bioText = d.bio.trim();
    if (role === 'seeker') {
      if (bioText.length > 0 && bioText.length < 15) {
        errs.bio = 'Write at least 15 characters — a short intro about you.';
      }
      if (bioText.length > 300) errs.bio = 'Keep the bio under 300 characters.';
      if (d.bioExp.trim().length > 300) errs.bioExp = 'Keep this under 300 characters.';
    }
    if (Object.keys(errs).length > 0) {
      setBasicErrors(errs);
      return;
    }
    if (!role || !email) {
      showToast('Account not linked — sign out and sign in again.');
      return;
    }
    setBasicSaving(true);
    try {
      const { error } = await supabase.rpc('upsert_auth_profile', {
        p_role: role,
        p_name: d.name.trim(),
        p_mobile: digits,
        p_email: email,
      });
      if (error) throw new Error(error.message);
      if (role === 'seeker') {
        const snapshot = profileJson ?? {};
        const next = {
          ...snapshot,
          bio: bioText,
          bioExp: d.bioExp.trim(),
          gender: d.gender,
          marital_status: d.marital,
          dob: d.dob.trim(),
          address: d.address.trim(),
          preferredHq: d.preferredHq.trim(),
          state: d.state.trim(),
          twoWheeler: d.twoWheeler,
          relocate: d.relocate,
          languages: d.languages,
        };
        setProfileJson(next);
        const { error: jsonError } = await supabase.rpc('update_auth_seeker_profile', {
          p_profile: next,
        });
        if (jsonError) {
          setProfileJson(snapshot);
          throw new Error(jsonError.message);
        }
      }
      setName(d.name.trim());
      setMobile(digits);
      setBasicOpen(false);
      showToast('Profile saved ✓');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save — try again.');
    } finally {
      setBasicSaving(false);
    }
  };

  // ---- Education modal ---------------------------------------------------
  const [eduOpen, setEduOpen] = useState(false);
  const [eduIndex, setEduIndex] = useState<number | null>(null);
  const [eduDraft, setEduDraft] = useState<EducationEntry>(EMPTY_EDU);
  const [eduErrors, setEduErrors] = useState<Record<string, string>>({});
  const [eduSaving, setEduSaving] = useState(false);

  const openEdu = (index: number | null) => {
    setEduIndex(index);
    setEduDraft(index === null ? { ...EMPTY_EDU } : { ...education[index] });
    setEduErrors({});
    setEduOpen(true);
  };

  const saveEdu = async () => {
    const errs: Record<string, string> = {};
    if (!eduDraft.degree.trim()) errs.degree = 'Degree / course is required.';
    if (!eduDraft.institution.trim()) errs.institution = 'College / school name is required.';
    if (eduDraft.year.trim()) {
      const y = Number(eduDraft.year.trim());
      const max = new Date().getFullYear() + 1;
      if (!/^\d{4}$/.test(eduDraft.year.trim()) || y < 1975 || y > max) {
        errs.year = `Enter a year between 1975 and ${max}.`;
      }
    }
    if (Object.keys(errs).length > 0) {
      setEduErrors(errs);
      return;
    }
    const entry: EducationEntry = {
      degree: eduDraft.degree.trim(),
      institution: eduDraft.institution.trim(),
      board: eduDraft.board.trim(),
      year: eduDraft.year.trim(),
      percentage: eduDraft.percentage.trim(),
    };
    const snapshot = education;
    const nextList = sortEducation(
      eduIndex === null ? [...education, entry] : education.map((e, i) => (i === eduIndex ? entry : e)),
    );
    setEducation(nextList);
    setEduSaving(true);
    const ok = await persist({ education: nextList }, 'Education saved ✓');
    if (!ok) setEducation(snapshot);
    else setEduOpen(false);
    setEduSaving(false);
  };

  const deleteEdu = (index: number) => {
    const entry = education[index];
    confirmDestructive('Remove education?', `${entry.degree || 'This entry'} will be removed.`, () => {
      const snapshot = education;
      const nextList = education.filter((_, i) => i !== index);
      setEducation(nextList);
      void persist({ education: nextList }, 'Education removed ✓').then((ok) => {
        if (!ok) setEducation(snapshot);
      });
    });
  };

  // ---- Work experience modal -------------------------------------------
  const [workOpen, setWorkOpen] = useState(false);
  const [workIndex, setWorkIndex] = useState<number | null>(null);
  const [workDraft, setWorkDraft] = useState<WorkDraft>(EMPTY_WORK);
  const [workErrors, setWorkErrors] = useState<Record<string, string>>({});
  const [workSaving, setWorkSaving] = useState(false);

  const openWork = (index: number | null) => {
    setWorkIndex(index);
    if (index === null) {
      setWorkDraft({ ...EMPTY_WORK });
    } else {
      const w = work[index];
      const [sy, sm] = w.start_date.split('-');
      const ey = w.end_date ? w.end_date.split('-') : ['', ''];
      setWorkDraft({
        role: w.role ?? '',
        company_name: w.company_name ?? '',
        division: w.division ?? '',
        hq: w.hq ?? '',
        startMonth: sm ? MONTHS[Number(sm) - 1] ?? '' : '',
        startYear: sy ?? '',
        endMonth: ey[1] ? MONTHS[Number(ey[1]) - 1] ?? '' : '',
        endYear: ey[0] ?? '',
        is_current: !!w.is_current,
      });
    }
    setWorkErrors({});
    setWorkOpen(true);
  };

  const saveWork = async () => {
    const d = workDraft;
    const errs: Record<string, string> = {};
    if (!d.role.trim()) errs.role = 'Role / designation is required.';
    if (!d.company_name.trim()) errs.company = 'Company name is required.';
    if (!d.startMonth || !d.startYear) errs.start = 'Start month and year are required.';
    if (!d.is_current && (!d.endMonth || !d.endYear)) errs.end = 'End month and year are required (or tick “Currently working here”).';
    if (!d.is_current && d.startMonth && d.startYear && d.endMonth && d.endYear) {
      if (ymOf(d.endMonth, d.endYear) < ymOf(d.startMonth, d.startYear)) {
        errs.end = 'End date cannot be before the start date.';
      }
    }
    if (Object.keys(errs).length > 0) {
      setWorkErrors(errs);
      return;
    }
    const entry: WorkEntry = {
      company_name: d.company_name.trim(),
      role: d.role.trim(),
      division: d.division.trim(),
      hq: d.hq.trim(),
      start_date: ymOf(d.startMonth, d.startYear),
      end_date: d.is_current ? null : ymOf(d.endMonth, d.endYear),
      is_current: d.is_current,
    };
    const snapshot = work;
    const nextList =
      workIndex === null ? [...work, entry] : work.map((w, i) => (i === workIndex ? entry : w));
    setWork(nextList);

    // Keep the shared single-job fields (used by Apply messages) in sync.
    const total = formatDuration(totalWorkMonths(nextList));
    const current = nextList.find((w) => w.is_current) ?? null;
    const latest = nextList.length
      ? [...nextList].sort((a, b) => (a.start_date < b.start_date ? 1 : -1))[0]
      : null;
    const patch: Record<string, unknown> = { work_experience: nextList };
    if (nextList.length === 0) {
      patch.totalExperience = '';
      patch.currentCompany = '';
      patch.currentRole = '';
    } else {
      patch.totalExperience = total;
      patch.currentCompany = current?.company_name ?? latest?.company_name ?? '';
      patch.currentRole = current?.role ?? latest?.role ?? '';
    }

    setWorkSaving(true);
    const ok = await persist(patch, 'Work experience saved ✓');
    if (!ok) setWork(snapshot);
    else setWorkOpen(false);
    setWorkSaving(false);
  };

  const deleteWork = (index: number) => {
    const entry = work[index];
    confirmDestructive('Remove company?', `${entry.company_name || 'This entry'} will be removed.`, () => {
      const snapshot = work;
      const nextList = work.filter((_, i) => i !== index);
      setWork(nextList);
      const current = nextList.find((w) => w.is_current) ?? null;
      const latest = nextList.length
        ? [...nextList].sort((a, b) => (a.start_date < b.start_date ? 1 : -1))[0]
        : null;
      const patch: Record<string, unknown> = { work_experience: nextList };
      if (nextList.length === 0) {
        patch.totalExperience = '';
        patch.currentCompany = '';
        patch.currentRole = '';
      } else {
        patch.totalExperience = formatDuration(totalWorkMonths(nextList));
        patch.currentCompany = current?.company_name ?? latest?.company_name ?? '';
        patch.currentRole = current?.role ?? latest?.role ?? '';
      }
      void persist(patch, 'Company removed ✓').then((ok) => {
        if (!ok) setWork(snapshot);
      });
    });
  };

  // ---- Derived view data -------------------------------------------------
  const isSeeker = role === 'seeker';
  const initials = (name.trim()[0] || email[0] || 'P').toUpperCase();
  const roleLabel = role === 'recruiter' ? 'Recruiter' : role === 'seeker' ? 'Job Seeker' : '—';
  const currentEntry = work.find((w) => w.is_current) ?? null;
  const previousEntries = work.filter((w) => !w.is_current);
  const languagesLabel = strList((profileJson ?? {}).languages).join(', ');
  const dobLabel = jsonStr('dob') ? formatDobLabel(jsonStr('dob')) : null;

  const workDuration = (w: WorkEntry): string =>
    formatDuration(monthsBetweenLocal(w.start_date, w.is_current ? null : w.end_date));

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
        <Text style={styles.backGlyph}>‹</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle}>My Profile</Text>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading your profile…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      {toast ? (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* 1 — Identity header */}
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={styles.identityInfo}>
            <Text style={styles.identityName} numberOfLines={1}>
              {name || '—'}
            </Text>
            <View style={styles.identityLine}>
              <MapPin size={13} color={colors.primary} strokeWidth={2.6} />
              <Text style={styles.identityMeta} numberOfLines={1}>
                HQ / City: {jsonStr('currentHq') || jsonStr('city') || jsonStr('preferredHq') || '—'}
              </Text>
            </View>
            <View style={styles.identityLine}>
              <Phone size={13} color={colors.primary} strokeWidth={2.6} />
              <Text style={styles.identityMeta} numberOfLines={1}>
                {mobile || '—'} • WhatsApp
              </Text>
            </View>
            <Text style={styles.memberSince}>
              {roleLabel} • Member since {memberSince}
            </Text>
          </View>
          <TouchableOpacity onPress={openBasic} style={styles.editBtn} activeOpacity={0.85}>
            <Pencil size={14} color={colors.white} strokeWidth={2.6} />
            <Text style={styles.editBtnText}>Edit</Text>
          </TouchableOpacity>
        </View>

        {isSeeker ? (
          <>
            {/* Experience toggle */}
            <View style={styles.toggleCard}>
              <Text style={styles.toggleLabel}>I am a…</Text>
              <Segmented
                options={['Fresher', 'Experienced']}
                value={experienceType === 'experienced' ? 'Experienced' : 'Fresher'}
                onChange={onToggleType}
              />
              <Text style={styles.toggleHint}>
                {experienceType === 'fresher'
                  ? 'Fresher — the Work Experience section stays hidden.'
                  : 'Experienced — add your companies below; totals update automatically.'}
              </Text>
            </View>

            {/* 2 — Basic & personal information */}
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.cardIcon}>
                  <User size={16} color={colors.primary} strokeWidth={2.6} />
                </View>
                <Text style={styles.cardTitle}>Basic & Personal Information</Text>
                <TouchableOpacity onPress={openBasic} hitSlop={10} style={styles.cardEdit}>
                  <Pencil size={15} color={colors.primary} strokeWidth={2.6} />
                </TouchableOpacity>
              </View>
              <View style={styles.grid}>
                <ViewRow label="Full Name" value={name} />
                <ViewRow label="Email (login)" value={email} />
                <ViewRow label="Contact / WhatsApp" value={mobile} />
                <ViewRow label="Gender" value={jsonStr('gender')} />
                <ViewRow label="Marital Status" value={jsonStr('marital_status')} />
                <ViewRow label="Date of Birth" value={dobLabel ?? (jsonStr('dob') || '—')} />
                <ViewRow label="Current Address / City" value={jsonStr('address')} wide />
                <ViewRow label="Preferred HQ / Territory" value={jsonStr('preferredHq')} />
                <ViewRow label="State" value={jsonStr('state')} />
                <ViewRow label="Two-Wheeler / DL" value={jsonStr('twoWheeler')} />
                <ViewRow label="Willing to Relocate" value={jsonStr('relocate')} />
                <ViewRow label="Languages Known" value={languagesLabel} wide />
                <ViewRow label="Basic Bio *" value={str((profileJson ?? {}).bio)} wide />
                <ViewRow label="Work Experience summary" value={str((profileJson ?? {}).bioExp)} wide />
              </View>
            </View>

            {/* 3 — Education timeline */}
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.cardIcon}>
                  <GraduationCap size={16} color={colors.primary} strokeWidth={2.6} />
                </View>
                <Text style={styles.cardTitle}>Education</Text>
                <TouchableOpacity onPress={() => openEdu(null)} hitSlop={10} style={styles.addSmall}>
                  <Plus size={14} color={colors.white} strokeWidth={3} />
                  <Text style={styles.addSmallText}>Add</Text>
                </TouchableOpacity>
              </View>
              {education.length === 0 ? (
                <Text style={styles.empty}>No education added yet — tap + Add to start your timeline.</Text>
              ) : (
                education.map((e, i) => (
                  <View key={`${e.degree}-${e.institution}-${i}`} style={styles.entry}>
                    <View style={styles.entryBody}>
                      <Text style={styles.entryTitle} numberOfLines={1}>
                        {e.degree || '—'}
                      </Text>
                      <Text style={styles.entrySub} numberOfLines={2}>
                        {e.institution}
                        {e.board ? ` • ${e.board}` : ''}
                      </Text>
                      <View style={styles.metaRow}>
                        {e.year ? (
                          <View style={styles.metaChip}>
                            <CalendarDays size={11} color={colors.primary} strokeWidth={2.8} />
                            <Text style={styles.metaChipText}>{e.year}</Text>
                          </View>
                        ) : null}
                        {e.percentage ? (
                          <View style={styles.metaChip}>
                            <Text style={styles.metaChipText}>{e.percentage}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <TouchableOpacity onPress={() => openEdu(i)} hitSlop={8} style={styles.iconBtn}>
                      <Pencil size={15} color={colors.primary} strokeWidth={2.6} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deleteEdu(i)} hitSlop={8} style={styles.iconBtn}>
                      <Trash2 size={15} color={colors.danger} strokeWidth={2.4} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>

            {/* 4 — Work experience (Experienced only) */}
            {experienceType === 'experienced' ? (
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.cardIcon}>
                    <Briefcase size={16} color={colors.primary} strokeWidth={2.6} />
                  </View>
                  <Text style={styles.cardTitle}>Work Experience</Text>
                  <View style={styles.totalBadge}>
                    <Text style={styles.totalBadgeText}>
                      Total: {formatDuration(totalWorkMonths(work))}
                    </Text>
                  </View>
                </View>

                {work.length === 0 ? (
                  <Text style={styles.empty}>
                    No companies yet — tap + Add Company to record your experience.
                  </Text>
                ) : null}

                {currentEntry ? (
                  <View style={[styles.entry, styles.entryCurrent]}>
                    <View style={styles.entryBody}>
                      <View style={styles.presentBadge}>
                        <Text style={styles.presentText}>Present</Text>
                      </View>
                      <Text style={styles.entryTitle} numberOfLines={1}>
                        {currentEntry.role || '—'}
                      </Text>
                      <Text style={styles.entrySub} numberOfLines={2}>
                        {currentEntry.company_name}
                        {currentEntry.division ? ` • ${currentEntry.division}` : ''}
                      </Text>
                      <Text style={styles.entrySub} numberOfLines={1}>
                        HQ: {currentEntry.hq || '—'}
                      </Text>
                      <View style={styles.metaRow}>
                        <View style={styles.metaChip}>
                          <CalendarDays size={11} color={colors.primary} strokeWidth={2.8} />
                          <Text style={styles.metaChipText}>
                            {formatMonthLabel(currentEntry.start_date)} → Present
                          </Text>
                        </View>
                        <View style={[styles.metaChip, styles.metaChipAmber]}>
                          <Text style={[styles.metaChipText, { color: '#92400E' }]}>
                            {workDuration(currentEntry)}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() => openWork(work.indexOf(currentEntry))}
                      hitSlop={8}
                      style={styles.iconBtn}
                    >
                      <Pencil size={15} color={colors.primary} strokeWidth={2.6} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => deleteWork(work.indexOf(currentEntry))}
                      hitSlop={8}
                      style={styles.iconBtn}
                    >
                      <Trash2 size={15} color={colors.danger} strokeWidth={2.4} />
                    </TouchableOpacity>
                  </View>
                ) : null}

                {previousEntries.map((w) => {
                  const idx = work.indexOf(w);
                  return (
                    <View key={`${w.company_name}-${w.start_date}-${idx}`} style={styles.entry}>
                      <View style={styles.entryBody}>
                        <Text style={styles.entryTitle} numberOfLines={1}>
                          {w.role || '—'}
                        </Text>
                        <Text style={styles.entrySub} numberOfLines={2}>
                          {w.company_name}
                          {w.division ? ` • ${w.division}` : ''}
                        </Text>
                        <Text style={styles.entrySub} numberOfLines={1}>
                          HQ: {w.hq || '—'}
                        </Text>
                        <View style={styles.metaRow}>
                          <View style={styles.metaChip}>
                            <CalendarDays size={11} color={colors.primary} strokeWidth={2.8} />
                            <Text style={styles.metaChipText}>
                              {formatMonthLabel(w.start_date)} → {w.end_date ? formatMonthLabel(w.end_date) : '—'}
                            </Text>
                          </View>
                          <View style={[styles.metaChip, styles.metaChipAmber]}>
                            <Text style={[styles.metaChipText, { color: '#92400E' }]}>
                              {workDuration(w)}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <TouchableOpacity onPress={() => openWork(idx)} hitSlop={8} style={styles.iconBtn}>
                        <Pencil size={15} color={colors.primary} strokeWidth={2.6} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => deleteWork(idx)} hitSlop={8} style={styles.iconBtn}>
                        <Trash2 size={15} color={colors.danger} strokeWidth={2.4} />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                <TouchableOpacity
                  onPress={() => openWork(null)}
                  activeOpacity={0.85}
                  style={styles.addCompany}
                >
                  <Plus size={16} color={colors.white} strokeWidth={3} />
                  <Text style={styles.addCompanyText}>Add Company</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </>
        ) : (
          /* Non-seekers keep the simple identity fields */
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.cardIcon}>
                <User size={16} color={colors.primary} strokeWidth={2.6} />
              </View>
              <Text style={styles.cardTitle}>Account Information</Text>
              <TouchableOpacity onPress={openBasic} hitSlop={10} style={styles.cardEdit}>
                <Pencil size={15} color={colors.primary} strokeWidth={2.6} />
              </TouchableOpacity>
            </View>
            <View style={styles.grid}>
              <ViewRow label="Full Name" value={name} />
              <ViewRow label="Email (login)" value={email} />
              <ViewRow label="Contact" value={mobile} />
              <ViewRow label="Account Type" value={roleLabel} />
            </View>
          </View>
        )}

        <Text style={styles.note}>
          Email and account type stay fixed — they protect your plan, purchases and saved jobs.
        </Text>
        <View style={{ height: 44 }} />
      </ScrollView>

      {/* 5 — Slide-up edit modals */}
      <SheetModal
        visible={basicOpen}
        title="Edit Basic & Personal Information"
        onClose={() => setBasicOpen(false)}
        onSave={() => void saveBasic()}
        saving={basicSaving}
        saveLabel="Save Changes"
      >
        <Field
          label="Full Name"
          required
          value={basicDraft.name}
          onChangeText={(t) => setBasicDraft((d) => ({ ...d, name: t }))}
          placeholder="e.g. Ramesh Reddy"
          autoCapitalize="words"
          error={basicErrors.name}
        />
        <Field
          label="Contact / WhatsApp Number"
          required
          value={basicDraft.mobile}
          onChangeText={(t) => setBasicDraft((d) => ({ ...d, mobile: t }))}
          placeholder="10-digit mobile number"
          keyboardType="phone-pad"
          maxLength={14}
          error={basicErrors.mobile}
        />
        <Field label="Email (login)" value={email} editable={false} />

        {isSeeker ? (
          <>
            <Text style={styles.modalLabel}>Gender</Text>
            <ChipMulti
              options={GENDERS}
              selected={basicDraft.gender ? [basicDraft.gender] : []}
              onToggle={(v) =>
                setBasicDraft((d) => ({ ...d, gender: d.gender === v ? '' : v }))
              }
            />
            <Text style={styles.modalLabel}>Marital Status</Text>
            <ChipMulti
              options={MARITAL_STATUSES}
              selected={basicDraft.marital ? [basicDraft.marital] : []}
              onToggle={(v) =>
                setBasicDraft((d) => ({ ...d, marital: d.marital === v ? '' : v }))
              }
            />
            <Field
              label="Date of Birth"
              value={basicDraft.dob}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, dob: t }))}
              placeholder="YYYY-MM-DD (e.g. 1994-07-29)"
              error={basicErrors.dob}
            />
            {basicDraft.dob.trim() && !basicErrors.dob ? (
              <Text style={styles.calcHint}>
                {formatDobLabel(basicDraft.dob) ?? 'Enter a valid date to see your age.'}
              </Text>
            ) : null}
            <Field
              label="Current Address / City"
              value={basicDraft.address}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, address: t }))}
              placeholder="e.g. Jayanagar, Bengaluru"
            />
            <Field
              label="Preferred HQ / Territory"
              value={basicDraft.preferredHq}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, preferredHq: t }))}
              placeholder="e.g. Bengaluru South"
            />
            <Field
              label="State"
              value={basicDraft.state}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, state: t }))}
              placeholder="e.g. Karnataka"
              autoCapitalize="words"
            />
            <Text style={styles.modalLabel}>Two-Wheeler / Driving License</Text>
            <ChipMulti
              options={['Yes', 'No']}
              selected={basicDraft.twoWheeler ? [basicDraft.twoWheeler] : []}
              onToggle={(v) =>
                setBasicDraft((d) => ({ ...d, twoWheeler: d.twoWheeler === v ? '' : v }))
              }
            />
            <Text style={styles.modalLabel}>Willing to Relocate</Text>
            <ChipMulti
              options={['Yes', 'No']}
              selected={basicDraft.relocate ? [basicDraft.relocate] : []}
              onToggle={(v) => setBasicDraft((d) => ({ ...d, relocate: d.relocate === v ? '' : v }))
              }
            />
            <Text style={styles.modalLabel}>Languages Known</Text>
            <ChipMulti
              options={LANGUAGES}
              selected={basicDraft.languages}
              onToggle={(v) =>
                setBasicDraft((d) => ({
                  ...d,
                  languages: d.languages.includes(v)
                    ? d.languages.filter((x) => x !== v)
                    : [...d.languages, v],
                }))
              }
            />
            <Field
              label="Basic Bio * (required to apply)"
              value={basicDraft.bio}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, bio: t }))}
              placeholder="Short intro — travels with your mail / WhatsApp application"
              multiline
              maxLength={300}
              error={basicErrors.bio}
            />
            <Field
              label="Work Experience summary"
              value={basicDraft.bioExp}
              onChangeText={(t) => setBasicDraft((d) => ({ ...d, bioExp: t }))}
              placeholder="One-line summary (optional — the companies below fill this in)"
              multiline
              maxLength={300}
              error={basicErrors.bioExp}
            />
          </>
        ) : null}
      </SheetModal>

      <SheetModal
        visible={eduOpen}
        title={eduIndex === null ? 'Add Education' : 'Edit Education'}
        onClose={() => setEduOpen(false)}
        onSave={() => void saveEdu()}
        saving={eduSaving}
      >
        <Field
          label="Degree / Course"
          required
          value={eduDraft.degree}
          onChangeText={(t) => setEduDraft((d) => ({ ...d, degree: t }))}
          placeholder="e.g. B.Pharm, PUC, 10th SSLC"
          error={eduErrors.degree}
        />
        <Field
          label="Institution / College Name"
          required
          value={eduDraft.institution}
          onChangeText={(t) => setEduDraft((d) => ({ ...d, institution: t }))}
          placeholder="e.g. Oxford College of Pharmacy"
          error={eduErrors.institution}
        />
        <Field
          label="Board / University"
          value={eduDraft.board}
          onChangeText={(t) => setEduDraft((d) => ({ ...d, board: t }))}
          placeholder="e.g. RGUHS / Karnataka Board"
        />
        <InlineSelect
          label="Passing Year"
          options={YEARS}
          value={eduDraft.year}
          onChange={(v) => setEduDraft((d) => ({ ...d, year: v }))}
          error={eduErrors.year}
        />
        <Field
          label="Percentage / CGPA"
          value={eduDraft.percentage}
          onChangeText={(t) => setEduDraft((d) => ({ ...d, percentage: t }))}
          placeholder="e.g. 78% or 8.2 CGPA"
        />
      </SheetModal>

      <SheetModal
        visible={workOpen}
        title={workIndex === null ? 'Add Company' : 'Edit Company'}
        onClose={() => setWorkOpen(false)}
        onSave={() => void saveWork()}
        saving={workSaving}
      >
        <Field
          label="Role / Designation"
          required
          value={workDraft.role}
          onChangeText={(t) => setWorkDraft((d) => ({ ...d, role: t }))}
          placeholder="e.g. Field Medical Representative"
          error={workErrors.role}
        />
        <Field
          label="Company Name"
          required
          value={workDraft.company_name}
          onChangeText={(t) => setWorkDraft((d) => ({ ...d, company_name: t }))}
          placeholder="e.g. Sun Pharma"
          error={workErrors.company}
        />
        <Field
          label="Division / Therapy"
          value={workDraft.division}
          onChangeText={(t) => setWorkDraft((d) => ({ ...d, division: t }))}
          placeholder="e.g. Cardio Diabetic"
        />
        <Field
          label="HQ / Territory"
          value={workDraft.hq}
          onChangeText={(t) => setWorkDraft((d) => ({ ...d, hq: t }))}
          placeholder="e.g. Bengaluru South"
        />
        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <InlineSelect
              label="Start Month"
              required
              options={MONTHS}
              value={workDraft.startMonth}
              onChange={(v) => setWorkDraft((d) => ({ ...d, startMonth: v }))}
              error={workErrors.start}
            />
          </View>
          <View style={{ flex: 1 }}>
            <InlineSelect
              label="Start Year"
              required
              options={YEARS}
              value={workDraft.startYear}
              onChange={(v) => setWorkDraft((d) => ({ ...d, startYear: v }))}
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={() => setWorkDraft((d) => ({ ...d, is_current: !d.is_current }))}
          activeOpacity={0.8}
          style={styles.checkRow}
        >
          <View style={[styles.checkBox, workDraft.is_current && styles.checkBoxOn]}>
            {workDraft.is_current ? <Check size={14} color={colors.white} strokeWidth={3.2} /> : null}
          </View>
          <Text style={styles.checkLabel}>Currently working here</Text>
        </TouchableOpacity>

        {!workDraft.is_current ? (
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <InlineSelect
                label="End Month"
                required
                options={MONTHS}
                value={workDraft.endMonth}
                onChange={(v) => setWorkDraft((d) => ({ ...d, endMonth: v }))}
                error={workErrors.end}
              />
            </View>
            <View style={{ flex: 1 }}>
              <InlineSelect
                label="End Year"
                required
                options={YEARS}
                value={workDraft.endYear}
                onChange={(v) => setWorkDraft((d) => ({ ...d, endYear: v }))}
              />
            </View>
          </View>
        ) : (
          <Text style={styles.calcHint}>End date hidden — duration runs up to today.</Text>
        )}
      </SheetModal>
    </SafeAreaView>
  );
}

/** Local months helper (kept here so the import list stays tidy). */
function monthsBetweenLocal(start: string, end?: string | null): number {
  const [sy, sm] = start.split('-').map(Number);
  if (!sy || !sm) return 0;
  let ey: number;
  let em: number;
  if (end) {
    const [y, m] = end.split('-').map(Number);
    if (!y || !m) return 0;
    ey = y;
    em = m;
  } else {
    const now = new Date();
    ey = now.getFullYear();
    em = now.getMonth() + 1;
  }
  return Math.max(0, (ey - sy) * 12 + (em - sm));
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  backBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center',
  },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '900' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { fontSize: 13.5, fontWeight: '700', color: colors.textMuted },
  toast: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 36 : 26,
    alignSelf: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
    zIndex: 60,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  toastText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  scroll: { flex: 1 },
  body: { padding: 16, gap: 12 },

  identity: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  avatar: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 25, fontWeight: '900', color: colors.primary },
  identityInfo: { flex: 1, gap: 3 },
  identityName: { fontSize: 17, fontWeight: '900', color: colors.text },
  identityLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  identityMeta: { fontSize: 12.5, fontWeight: '700', color: '#334155', flex: 1 },
  memberSince: { marginTop: 3, fontSize: 11, fontWeight: '700', color: colors.textMuted },
  editBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.primary, borderRadius: 999,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  editBtnText: { color: colors.white, fontSize: 13, fontWeight: '900' },

  toggleCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  toggleLabel: { fontSize: 12, fontWeight: '900', color: colors.textMuted, letterSpacing: 0.5 },
  toggleHint: { fontSize: 11.5, fontWeight: '600', color: colors.textMuted, lineHeight: 16 },

  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cardIcon: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center',
  },
  cardTitle: { flex: 1, fontSize: 14.5, fontWeight: '900', color: colors.text },
  cardEdit: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center',
  },
  addSmall: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.primary, borderRadius: 999,
    paddingHorizontal: 11, paddingVertical: 7,
  },
  addSmallText: { color: colors.white, fontSize: 12, fontWeight: '900' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  empty: { fontSize: 12.5, fontWeight: '600', color: colors.textMuted, lineHeight: 18, paddingVertical: 6 },

  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
  },
  entryCurrent: { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' },
  entryBody: { flex: 1, gap: 3 },
  entryTitle: { fontSize: 14.5, fontWeight: '900', color: colors.text },
  entrySub: { fontSize: 12.5, fontWeight: '600', color: '#475569', lineHeight: 17 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  metaChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.primarySoft, borderRadius: 999,
    paddingHorizontal: 9, paddingVertical: 4,
  },
  metaChipAmber: { backgroundColor: colors.amberSoft },
  metaChipText: { fontSize: 11.5, fontWeight: '800', color: colors.primary },
  presentBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#16A34A', borderRadius: 999,
    paddingHorizontal: 9, paddingVertical: 3, marginBottom: 2,
  },
  presentText: { color: '#fff', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4 },
  iconBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  totalBadge: { backgroundColor: colors.amberSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  totalBadgeText: { fontSize: 11.5, fontWeight: '900', color: '#92400E' },
  addCompany: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    backgroundColor: colors.primary, borderRadius: 999,
    paddingVertical: 13, marginTop: 4,
  },
  addCompanyText: { color: colors.white, fontSize: 14, fontWeight: '900' },

  modalLabel: { fontSize: 12, fontWeight: '800', color: '#334155', marginTop: 4 },
  calcHint: { fontSize: 12, fontWeight: '800', color: colors.primary, marginTop: -2 },
  row2: { flexDirection: 'row', gap: 10 },
  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm + 2, padding: 12,
  },
  checkBox: {
    width: 22, height: 22, borderRadius: 6,
    borderWidth: 2, borderColor: '#94A3B8',
    alignItems: 'center', justifyContent: 'center',
  },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkLabel: { fontSize: 14, fontWeight: '800', color: colors.text },

  note: {
    fontSize: 11.5, color: colors.textMuted, textAlign: 'center',
    lineHeight: 16, fontWeight: '600', marginTop: 6,
  },
});
