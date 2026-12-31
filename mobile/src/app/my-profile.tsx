import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth';
import { missingRequiredLabels, profileStatus } from '@/lib/profile';
import { readMemberCache, writeMemberCache } from '@/lib/memberCache';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/lib/theme';
import { sheetBottomRoom } from '@/lib/layout';
import { formatDateOnly } from '@/lib/format';

const MOBILE_RE = /^[6-9]\d{9}$/;

/* ── Seeker profile JSON (merged with web-written keys — never clobbered) ── */

type EduLevel = '10th' | '12th' | 'ITI' | 'Diploma' | 'Degree' | 'Postgraduate' | 'PhD' | 'Other';
const EDU_LEVELS: EduLevel[] = ['10th', '12th', 'ITI', 'Diploma', 'Degree', 'Postgraduate', 'PhD', 'Other'];
const eduInstituteLabel = (l: EduLevel): string =>
  l === 'Degree' || l === 'Postgraduate'
    ? 'College / University *'
    : l === 'PhD'
      ? 'University / Research Centre *'
      : 'School / College / Institute *';
const eduInstitutePlaceholder = (l: EduLevel): string => {
  if (l === 'Degree') return 'e.g. Bangalore University — B.Sc';
  if (l === 'Postgraduate') return 'e.g. M.Sc / MBA — college name';
  if (l === 'PhD') return 'e.g. University name — PhD subject';
  if (l === 'ITI' || l === 'Diploma') return 'e.g. Institute name — trade / branch';
  if (l === 'Other') return 'e.g. Institute / Board / Online platform name';
  return 'e.g. Govt PU College / School name';
};
type EducationEntry = { id: string; level: EduLevel; college: string; year: string; percentage: string; detail?: string };
type ExperienceEntry = { id: string; role: string; company: string; start: string; end: string };

type ProfileJSON = Record<string, unknown> & {
  experienceType?: 'fresher' | 'experienced';
  dob?: string;            // ISO YYYY-MM-DD
  gender?: string;
  city?: string;
  preferredHq?: string;
  twoWheeler?: string;     // 'Yes' | 'No'
  license?: string;        // 'Yes' | 'No'
  willingToRelocate?: string; // 'Yes' | 'No'
  languages?: string;      // comma separated
  currentCompany?: string;
  currentRole?: string;
  currentStartDate?: string; // MM/YYYY (job runs till "Present")
  totalExperience?: string;  // derived label, also read by website / recruiters
  education?: EducationEntry[];
  experience?: ExperienceEntry[]; // previous companies
};

/* ── date helpers (accept MM/YYYY, YYYY-MM, YYYY-MM-DD, DD/MM/YYYY) ── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type YearMonth = { y: number; m: number };

const parseMonth = (s: unknown): YearMonth | null => {
  const t = asText(s).trim();
  let m: YearMonth | null = null;
  let mm = /^(\d{1,2})[/\-.](\d{4})$/.exec(t); // MM/YYYY
  if (mm) m = { y: Number(mm[2]), m: Number(mm[1]) };
  if (!m) {
    mm = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(t); // YYYY-MM(-DD)
    if (mm) m = { y: Number(mm[1]), m: Number(mm[2]) };
  }
  if (!m) return null;
  if (m.m < 1 || m.m > 12 || m.y < 1950 || m.y > 2100) return null;
  return m;
};

const parseDobIso = (t: unknown): string | null => {
  const s = asText(t).trim();
  let y = 0, mo = 0, d = 0;
  let mm = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(s); // DD/MM/YYYY
  if (mm) { d = Number(mm[1]); mo = Number(mm[2]); y = Number(mm[3]); }
  else {
    mm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); // YYYY-MM-DD
    if (mm) { y = Number(mm[1]); mo = Number(mm[2]); d = Number(mm[3]); }
  }
  if (!mm) return null;
  if (y < 1950 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const ageFromDob = (iso?: string): number | null => {
  if (!iso) return null;
  const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!mm) return null;
  const dob = new Date(Number(mm[1]), Number(mm[2]) - 1, Number(mm[3]));
  const now = new Date();
  if (dob > now) return null;
  let age = now.getFullYear() - dob.getFullYear();
  const before = now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate());
  if (before) age -= 1;
  return age;
};

const nowYM = (): YearMonth => ({ y: new Date().getFullYear(), m: new Date().getMonth() + 1 });

/** inclusive month count between two YearMonth points; null when reversed */
const monthsInclusive = (a: YearMonth, b: YearMonth): number | null => {
  const n = (b.y - a.y) * 12 + (b.m - a.m) + 1;
  return n < 0 ? null : n;
};

const durationLabel = (months: number): string => {
  if (!months || months < 1) return '—';
  const y = Math.floor(months / 12);
  const r = months % 12;
  const parts: string[] = [];
  if (y > 0) parts.push(`${y} ${y === 1 ? 'yr' : 'yrs'}`);
  if (r > 0) parts.push(`${r} ${r === 1 ? 'mo' : 'mos'}`);
  return parts.join(' ') || '—';
};

const fmtMY = (s?: string): string => {
  const ym = parseMonth(s || '');
  return ym ? `${MONTHS[ym.m - 1]} ${ym.y}` : (s || '—');
};

const totalExperienceLabel = (p: ProfileJSON): string => {
  const entries = Array.isArray(p.experience) ? p.experience : [];
  let total = 0;
  const start = parseMonth(p.currentStartDate || '');
  if (start) {
    const cur = monthsInclusive(start, nowYM());
    if (cur) total += cur;
  }
  for (const e of entries) {
    const s = parseMonth(e?.start || '');
    const en = parseMonth(e?.end || '');
    if (s && en) {
      const n = monthsInclusive(s, en);
      if (n) total += n;
    }
  }
  if (total >= 1) return durationLabel(total);
  const legacy = asText(p.totalExperience).trim();
  return legacy || '—';
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Robust text coercion — the profile JSONB may hold non-strings written by
    other clients (e.g. languages as an array). Arrays become "A, B, C",
    numbers/booleans stringify, null/undefined become ''. */
const asText = (v: unknown): string => {
  if (Array.isArray(v)) return v.map((x) => (x == null ? '' : String(x))).filter((s) => s.trim()).join(', ');
  if (typeof v === 'string') return v;
  if (v == null) return '';
  return String(v);
};

/* ── small reusable UI pieces ── */

function Segmented({
  value, options, onChange, disabled,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.segWrap, disabled && { opacity: 0.6 }]}>
      {options.map((opt) => {
        const active = value === opt;
        return (
          <TouchableOpacity
            key={opt}
            disabled={disabled}
            onPress={() => onChange(opt)}
            style={[styles.segBtn, active && styles.segBtnActive]}
            activeOpacity={0.85}
          >
            <Text style={[styles.segText, active && styles.segTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Wrapping chip grid — for pickers with more options than fit a row. */
function ChipPicker({
  value, options, onChange, disabled,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.chipWrap, disabled && { opacity: 0.6 }]}>
      {options.map((opt) => {
        const active = value === opt;
        return (
          <TouchableOpacity
            key={opt}
            disabled={disabled}
            onPress={() => onChange(opt)}
            style={[styles.chip, active && styles.chipActive]}
            activeOpacity={0.85}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Sheet({
  visible, title, onClose, children, footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  // Mounting this sheet is expensive (a dozen inputs each). On web a hidden
  // Modal keeps its children mounted, so every closed sheet used to be built
  // at screen-open time — that is the lag this removes.
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: sheetBottomRoom(insets.bottom, 12) }]}>
          <View style={styles.sheetHandleWrap}>
            <View style={styles.sheetHandle} />
          </View>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <Text style={styles.sheetClose}>✕</Text>
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const FooterBar = ({ saveLabel, onSave, onCancel }: { saveLabel: string; onSave: () => void; onCancel: () => void }) => (
  <View style={styles.footerBar}>
    <TouchableOpacity style={styles.footerCancel} onPress={onCancel} activeOpacity={0.85}>
      <Text style={styles.footerCancelText}>Cancel</Text>
    </TouchableOpacity>
    <TouchableOpacity style={styles.footerSave} onPress={onSave} activeOpacity={0.85}>
      <Text style={styles.footerSaveText}>{saveLabel}</Text>
    </TouchableOpacity>
  </View>
);

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => {
  const starred = typeof label === 'string' && label.trimEnd().endsWith('*');
  const base = starred ? label.trim().slice(0, -1).trimEnd() : label;
  return (
    <View>
      <Text style={styles.fLabel}>
        {base}
        {starred ? <Text style={styles.reqStar}> *</Text> : ''}
      </Text>
      {children}
    </View>
  );
};

const SummaryRow = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.sRow}>
    <Text style={styles.sLabel}>{label}</Text>
    <Text style={styles.sValue}>{value || '—'}</Text>
  </View>
);

/* ── screen ── */

export default function MyProfileScreen() {
  const { session } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [memberSince, setMemberSince] = useState('—');

  const profileRef = useRef<ProfileJSON>({});
  const [experienceType, setExperienceType] = useState<'fresher' | 'experienced' | ''>('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [preferredHq, setPreferredHq] = useState('');
  const [twoWheeler, setTwoWheeler] = useState('');
  const [license, setLicense] = useState('');
  const [relocate, setRelocate] = useState('');
  const [languages, setLanguages] = useState('');
  const [desiredRole, setDesiredRole] = useState('');
  const [expectedPackage, setExpectedPackage] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [education, setEducation] = useState<EducationEntry[]>([]);
  const [prevCompanies, setPrevCompanies] = useState<ExperienceEntry[]>([]);

  // modal drafts
  const [personalOpen, setPersonalOpen] = useState(false);
  const [pDob, setPDob] = useState('');
  const [pGender, setPGender] = useState('');
  const [pCity, setPCity] = useState('');
  const [pState, setPState] = useState('');
  const [pHq, setPHq] = useState('');
  const [pTwo, setPTwo] = useState('');
  const [pLic, setPLic] = useState('');
  const [pReloc, setPReloc] = useState('');
  const [pLangs, setPLangs] = useState('');

  const [currentOpen, setCurrentOpen] = useState(false);
  const [cRole, setCRole] = useState('');
  const [cCompany, setCCompany] = useState('');
  const [cStart, setCStart] = useState('');

  const [eduModal, setEduModal] = useState<null | { index: number; level: EduLevel; college: string; year: string; percentage: string; detail: string }>(null);
  const [expModal, setExpModal] = useState<null | { index: number; role: string; company: string; start: string; end: string }>(null);

  const applyProfile = (p: ProfileJSON) => {
    setExperienceType(p.experienceType === 'experienced' ? 'experienced' : p.experienceType === 'fresher' ? 'fresher' : '');
    setDob(asText(p.dob));
    setGender(asText(p.gender));
    setCity(asText(p.city));
    setStateName(asText(p.state));
    setPreferredHq(asText(p.preferredHq));
    setTwoWheeler(asText(p.twoWheeler));
    setLicense(asText(p.license));
    setRelocate(asText(p.willingToRelocate));
    setLanguages(asText(p.languages));
    setDesiredRole(asText(p.desiredRole));
    setExpectedPackage(asText(p.expectedPackage));
    setNoticePeriod(asText(p.noticePeriod));
    setEducation(Array.isArray(p.education) ? p.education : []);
    setPrevCompanies(Array.isArray(p.experience) ? p.experience : []);
  };

  /** One row of `list_auth_profiles_for_current_user`. */
  type ProfileRow = {
    name?: string;
    mobile?: string;
    email?: string;
    role?: string;
    created_at?: string;
    profile?: ProfileJSON;
  };

  // Last known rows, so a save can refresh the cache without re-fetching.
  const rowsRef = useRef<ProfileRow[]>([]);

  /** Push account + profile values into the screen's state. */
  const applyRows = (rows: ProfileRow[]) => {
    if (rows.length === 0) return false;
    const p = rows[0];
    setName(p.name ?? '');
    setMobile(p.mobile ?? '');
    setEmail(p.email ?? session?.user?.email ?? '');
    setRole(p.role ?? '');
    setMemberSince(
      p.created_at
        ? formatDateOnly(p.created_at)
        : '—',
    );
    // The profile JSON lives on the Job Seeker row (recruiter rows keep it empty).
    const seekerRow = rows.find((r) => r.role === 'seeker') ?? p;
    profileRef.current = (seekerRow.profile ?? {}) as ProfileJSON;
    applyProfile(profileRef.current);
    rowsRef.current = rows;
    return true;
  };

  useEffect(() => {
    let active = true;
    const uid = session?.user.id;

    // Paint from the last known copy first, so the screen is never blank while
    // the network answers, then overwrite with live data.
    void readMemberCache<ProfileRow[]>(uid, 'member_profile').then((cached) => {
      if (!active || !cached || cached.length === 0) return;
      if (applyRows(cached)) setLoading(false);
    });

    void supabase
      .rpc('list_auth_profiles_for_current_user')
      .then(
        ({ data }) => {
          if (!active) return;
          const rows = (Array.isArray(data) ? data : []) as ProfileRow[];
          if (rows.length > 0) {
            void writeMemberCache(uid, 'member_profile', rows);
            applyRows(rows);
          } else {
            setEmail(session?.user?.email ?? '');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, session?.user.email]);

  /** merge-persist the seeker profile JSON (keeps website-written keys intact) */
  const persistProfile = async (patch: Partial<ProfileJSON>, successMsg?: string) => {
    const next = { ...profileRef.current, ...patch, updatedAt: new Date().toISOString() } as ProfileJSON;
    profileRef.current = next;
    applyProfile(next);
    setSavingProfile(true);
    try {
      const { error } = await supabase.rpc('update_auth_seeker_profile', { p_profile: next });
      if (error) throw new Error(error.message);
      // Keep the offline copy in step with what was just saved, so the next
      // visit to this screen shows it instantly.
      const uid = session?.user.id;
      const cached = await readMemberCache<ProfileRow[]>(uid, 'member_profile');
      const base = cached && cached.length > 0 ? cached : rowsRef.current;
      if (base.length > 0) {
        const idx = base.findIndex((r) => r.role === 'seeker');
        const target = idx >= 0 ? idx : 0;
        const updated = base.map((r, i) => (i === target ? { ...r, profile: next } : r));
        rowsRef.current = updated;
        void writeMemberCache(uid, 'member_profile', updated);
      }
      if (successMsg) Alert.alert('Saved ✅', successMsg);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const save = async () => {
    if (name.trim().length < 3) {
      Alert.alert('Full name', 'Enter your full name (minimum 3 letters).');
      return;
    }
    const digits = mobile.replace(/\D/g, '');
    if (!MOBILE_RE.test(digits)) {
      Alert.alert('Mobile number', 'Enter a correct 10-digit Indian mobile number.');
      return;
    }
    if (!role || !email) {
      Alert.alert('Account not linked', 'Please sign out and sign in again, then retry.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc('upsert_auth_profile', {
        p_role: role,
        p_name: name.trim(),
        p_mobile: digits,
        p_email: email,
      });
      if (error) throw new Error(error.message);
      setMobile(digits);
      Alert.alert('Profile saved ✅', 'Your profile details are updated.');
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const openPersonal = () => {
    setPDob(dob ? dob.split('-').reverse().join('/') : '');
    setPGender(asText(gender));
    setPCity(asText(city));
    setPState(asText(stateName));
    setPHq(asText(preferredHq));
    setPTwo(asText(twoWheeler));
    setPLic(asText(license));
    setPReloc(asText(relocate));
    setPLangs(asText(languages));
    setPersonalOpen(true);
  };

  const savePersonal = () => {
    let dobIso: string | undefined;
    if (pDob.trim()) {
      dobIso = parseDobIso(pDob) ?? undefined;
      if (!dobIso) {
        Alert.alert('Date of birth', 'Enter a valid date like 12/04/2001 (DD/MM/YYYY).');
        return;
      }
      const age = ageFromDob(dobIso);
      if (age !== null && age < 14) {
        Alert.alert('Date of birth', 'Age must be at least 14 years.');
        return;
      }
    }
    void persistProfile(
      {
        dob: dobIso ?? '',
        gender: asText(pGender),
        city: asText(pCity).trim(),
        state: asText(pState).trim(),
        preferredHq: asText(pHq).trim(),
        twoWheeler: asText(pTwo),
        license: asText(pLic),
        willingToRelocate: asText(pReloc),
        languages: asText(pLangs).trim(),
      },
      'Personal details updated.',
    );
    setPersonalOpen(false);
  };

  const openCurrent = () => {
    setCRole(experienceType === 'experienced' ? asText(profileRef.current.currentRole) : '');
    setCCompany(asText(profileRef.current.currentCompany));
    setCStart(asText(profileRef.current.currentStartDate));
    setCurrentOpen(true);
  };

  const saveCurrent = () => {
    if (!cCompany.trim()) {
      Alert.alert('Current company', 'Enter your current company name.');
      return;
    }
    const start = parseMonth(cStart);
    if (!start) {
      Alert.alert('Joining date', 'Enter the month you joined like 03/2024 (MM/YYYY).');
      return;
    }
    if (monthsInclusive(start, nowYM()) === null) {
      Alert.alert('Joining date', 'Joining month cannot be in the future.');
      return;
    }
    void persistProfile({
      currentRole: asText(cRole).trim(),
      currentCompany: asText(cCompany).trim(),
      currentStartDate: `${String(start.m).padStart(2, '0')}/${start.y}`,
      totalExperience: totalExperienceLabel({
        ...profileRef.current,
        currentStartDate: `${String(start.m).padStart(2, '0')}/${start.y}`,
        experience: prevCompanies,
      }),
    });
    setCurrentOpen(false);
  };

  const openEduAdd = () => setEduModal({ index: -1, level: 'Degree', college: '', year: '', percentage: '', detail: '' });
  const openEduEdit = (index: number) => {
    const e = education[index];
    // unknown stored levels pass through unchanged (chip just shows unselected);
    // corrupt/missing ones fall back to Degree
    const lvl = (EDU_LEVELS as string[]).includes(e.level)
      ? e.level
      : ((asText(e.level) || 'Degree') as EduLevel);
    setEduModal({ index, level: lvl, college: asText(e.college), year: asText(e.year), percentage: asText(e.percentage), detail: asText(e.detail) });
  };

  const saveEdu = () => {
    if (!eduModal) return;
    if (!eduModal.college.trim()) {
      Alert.alert('Education', 'Enter the college / school name.');
      return;
    }
    if (eduModal.year.trim() && !/^\d{4}$/.test(eduModal.year.trim())) {
      Alert.alert('Education', 'Year of passing should be a 4-digit year (e.g. 2023).');
      return;
    }
    const detail = asText(eduModal.detail).trim();
    if (eduModal.level === 'Other' && !detail) {
      Alert.alert('Education', 'Enter the course / education details (e.g. D.Pharm, B.Ed, Tally certification).');
      return;
    }
    const entry: EducationEntry = {
      id: eduModal.index >= 0 ? education[eduModal.index].id : newId(),
      level: eduModal.level,
      college: asText(eduModal.college).trim(),
      year: asText(eduModal.year).trim(),
      percentage: asText(eduModal.percentage).trim(),
      ...(detail ? { detail } : {}),
    };
    const next = [...education];
    if (eduModal.index >= 0) next[eduModal.index] = entry;
    else next.push(entry);
    void persistProfile({ education: next }, 'Education updated.');
    setEduModal(null);
  };

  const deleteEdu = (index: number) => {
    const e = education[index];
    Alert.alert('Delete education', `Remove ${e.level} — ${e.college}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void persistProfile({ education: education.filter((_, i) => i !== index) }, 'Education updated.'),
      },
    ]);
  };

  const openExpAdd = () => setExpModal({ index: -1, role: '', company: '', start: '', end: '' });
  const openExpEdit = (index: number) => {
    const e = prevCompanies[index];
    setExpModal({ index, role: asText(e.role), company: asText(e.company), start: asText(e.start), end: asText(e.end) });
  };

  const saveExp = () => {
    if (!expModal) return;
    if (!expModal.company.trim()) {
      Alert.alert('Previous company', 'Enter the company name.');
      return;
    }
    const start = parseMonth(expModal.start);
    const end = parseMonth(expModal.end);
    if (!start) {
      Alert.alert('Start date', 'Enter the joining month like 03/2021 (MM/YYYY).');
      return;
    }
    if (!end) {
      Alert.alert('End date', 'Enter the leaving month like 06/2023 (MM/YYYY).');
      return;
    }
    if (monthsInclusive(start, end) === null) {
      Alert.alert('Dates', 'End month must be after the start month.');
      return;
    }
    const entry: ExperienceEntry = {
      id: expModal.index >= 0 ? prevCompanies[expModal.index].id : newId(),
      role: asText(expModal.role).trim(),
      company: asText(expModal.company).trim(),
      start: `${String(start.m).padStart(2, '0')}/${start.y}`,
      end: `${String(end.m).padStart(2, '0')}/${end.y}`,
    };
    const next = [...prevCompanies];
    if (expModal.index >= 0) next[expModal.index] = entry;
    else next.push(entry);
    next.sort((a, b) => {
      const pa = parseMonth(a.start), pb = parseMonth(b.start);
      if (!pa || !pb) return 0;
      return (pb.y - pa.y) * 12 + (pb.m - pa.m); // newest first
    });
    void persistProfile(
      {
        experience: next,
        totalExperience: totalExperienceLabel({ ...profileRef.current, experience: next }),
      },
      'Work experience updated.',
    );
    setExpModal(null);
  };

  const deleteExp = (index: number) => {
    const e = prevCompanies[index];
    Alert.alert('Delete company', `Remove ${e.role ? `${e.role} — ` : ''}${e.company}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void persistProfile(
            {
              experience: prevCompanies.filter((_, i) => i !== index),
              totalExperience: totalExperienceLabel({ ...profileRef.current, experience: prevCompanies.filter((_, i) => i !== index) }),
            },
            'Work experience updated.',
          ),
      },
    ]);
  };

  const initials = (name.trim()[0] || email[0] || 'P').toUpperCase();
  const roleLabel = role === 'recruiter' ? 'Recruiter' : role === 'seeker' ? 'Job Seeker' : '—';
  const isSeeker = role === 'seeker';
  const age = ageFromDob(dob);
  const dobDisplay = dob ? `${dob.split('-').reverse().join('/')}${age !== null ? ` · ${age} yrs` : ''}` : '';
  const yesNo = (v: string) => (v === 'Yes' ? 'Yes' : v === 'No' ? 'No' : '');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>My Profile</Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <View style={styles.cardInfo}>
              <Text style={styles.cardEmail} numberOfLines={1}>
                {email || 'Not signed in'}
              </Text>
              <Text style={styles.cardMeta}>Member since {memberSince}</Text>
            </View>
          </View>

          <Text style={styles.reqLegend}>
            <Text style={styles.reqStar}>*</Text> Required — recruiters shortlist only complete profiles.
          </Text>
          <Text style={styles.label}>Full Name<Text style={styles.reqStar}> *</Text></Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Ramesh Reddy"
            placeholderTextColor="#94a3b8"
            style={styles.input}
            autoCapitalize="words"
            editable={!loading}
          />

          <Text style={styles.label}>Mobile Number<Text style={styles.reqStar}> *</Text></Text>
          <TextInput
            value={mobile}
            onChangeText={setMobile}
            placeholder="10-digit mobile number"
            placeholderTextColor="#94a3b8"
            keyboardType="phone-pad"
            style={styles.input}
            editable={!loading}
          />

          <Text style={styles.label}>Email (login)<Text style={styles.reqStar}> *</Text></Text>
          <TextInput value={email} style={[styles.input, styles.inputLocked]} editable={false} />

          <Text style={styles.label}>Account Type</Text>
          <View style={styles.roleRow}>
            <Text style={styles.roleChip}>{roleLabel}</Text>
            <Text style={styles.roleHint}>Contact support to switch Job Seeker ↔ Recruiter</Text>
          </View>

          {isSeeker ? (
            <>
              {/* ── Profile completeness (blocks applying until filled) ── */}
              {(() => {
                // The SAME record the Home page banner is judged on — including the
                // pass-out year recovered from an Education entry, so the two screens can
                // never disagree about whether a required field is still empty.
                const record = {
                  ...profileRef.current,
                  experienceType,
                  city,
                  state: stateName,
                  desiredRole,
                  expectedPackage,
                  noticePeriod,
                  education,
                  currentCompany: asText(profileRef.current.currentCompany),
                  currentRole: asText(profileRef.current.currentRole),
                  passingYear: asText(profileRef.current.passingYear),
                };
                const account = { name, mobile: mobile.replace(/[^0-9]/g, '').slice(-10), email };
                const status = profileStatus(record, account);
                const missingShort = missingRequiredLabels(record, account);
                if (status.complete && status.optionalGaps.length === 0) {
                  return (
                    <View style={[styles.completeCard, { borderColor: '#bbf7d0', backgroundColor: '#f0fdf4' }]}>
                      <Text style={[styles.completeTitle, { color: '#14532d' }]}>✅ Profile complete</Text>
                      <Text style={styles.sectionHint}>
                        Recruiters can shortlist you and see your full details.
                      </Text>
                    </View>
                  );
                }
                return (
                  <View style={styles.completeCard}>
                    <View style={styles.completeTop}>
                      <Text style={styles.completeTitle}>Profile completeness</Text>
                      <Text style={styles.completePct}>{status.percent}%</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { width: `${Math.max(status.percent, 6)}%` }]} />
                    </View>
                    {status.blockingGaps.length > 0 ? (
                      <>
                        {/* Owner wording, identical to the Home banner, so the member sees
                            the same exact list of what is still empty. */}
                        <Text style={styles.missingLine} testID="profile-missing-list">
                          Missing: {missingShort.join(', ')}
                        </Text>
                        <Text style={styles.completeSub}>
                          {`Required before you apply to a job (${missingShort.length} field${missingShort.length === 1 ? '' : 's'}):`}
                        </Text>
                        {status.blockingGaps.map((gap) => (
                          <Text key={gap.key} style={styles.gapRow}>
                            • {gap.label}
                          </Text>
                        ))}
                      </>
                    ) : (
                      <Text style={styles.completeOk}>✅ All required details are filled.</Text>
                    )}
                    {status.optionalGaps.length > 0 ? (
                      <Text style={styles.completeSub}>
                        Also helps you get hired: {status.optionalGaps.map((g) => g.label).join(', ')}.
                      </Text>
                    ) : null}
                  </View>
                );
              })()}

              {/* ── Job Preferences (recruiters match on these) ── */}
              <SectionCard title="Job Preferences">
                <Text style={styles.label}>Required role / designation<Text style={styles.reqStar}> *</Text></Text>
                <TextInput
                  value={desiredRole}
                  onChangeText={setDesiredRole}
                  placeholder="e.g. Medical Representative / ASM"
                  placeholderTextColor="#94a3b8"
                  style={styles.input}
                  autoCapitalize="words"
                />
                <Text style={styles.label}>Expected salary / package</Text>
                <TextInput
                  value={expectedPackage}
                  onChangeText={setExpectedPackage}
                  placeholder="e.g. ₹35,000 per month"
                  placeholderTextColor="#94a3b8"
                  style={styles.input}
                />
                <Text style={styles.label}>Notice period</Text>
                <TextInput
                  value={noticePeriod}
                  onChangeText={setNoticePeriod}
                  placeholder="e.g. 30 days / Immediately"
                  placeholderTextColor="#94a3b8"
                  style={styles.input}
                />
                <TouchableOpacity
                  style={[styles.smallSave, savingProfile && { opacity: 0.6 }]}
                  disabled={savingProfile}
                  onPress={() =>
                    void persistProfile(
                      {
                        desiredRole: desiredRole.trim(),
                        expectedPackage: expectedPackage.trim(),
                        noticePeriod: noticePeriod.trim(),
                      },
                      'Job preferences updated.',
                    )
                  }
                >
                  <Text style={styles.smallSaveText}>💾 Save Job Preferences</Text>
                </TouchableOpacity>
              </SectionCard>

              {/* ── Fresher / Experienced toggle ── */}
              <SectionCard title="Experience">
                <Segmented
                  value={experienceType === 'experienced' ? 'Experienced' : 'Fresher'}
                  options={['Fresher', 'Experienced']}
                  disabled={savingProfile || loading}
                  onChange={(v) =>
                    void persistProfile({ experienceType: v === 'Experienced' ? 'experienced' : 'fresher' })
                  }
                />
                <Text style={styles.sectionHint}>
                  {experienceType === 'experienced'
                    ? 'Your work experience card is visible below — recruiters see your total experience.'
                    : 'Choose Experienced if you have worked before — extra fields open up.'}
                </Text>
              </SectionCard>

              {/* ── Personal Details ── */}
              <SectionCard
                title="Personal Details"
                action="Edit"
                onAction={openPersonal}
              >
                <SummaryRow label="Date of birth" value={dobDisplay} />
                <SummaryRow label="Gender" value={gender} />
                <SummaryRow label="City" value={city} />
                <SummaryRow label="State" value={stateName} />
                <SummaryRow label="Preferred HQ" value={preferredHq} />
                <SummaryRow label="Two-wheeler" value={yesNo(twoWheeler)} />
                <SummaryRow label="Driving licence" value={yesNo(license)} />
                <SummaryRow label="Willing to relocate" value={yesNo(relocate)} />
                <SummaryRow label="Languages" value={languages} />
              </SectionCard>

              {/* ── Education ── */}
              <SectionCard
                title="Education"
                action="+ Add"
                onAction={openEduAdd}
              >
                {education.length === 0 ? (
                  <Text style={styles.emptyText}>
                    Add your Degree, 12th and 10th details — college, year and percentage.
                  </Text>
                ) : (
                  education.map((e, i) => (
                    <View key={e.id} style={styles.entryRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entryTitle}>
                          {e.level === 'Other' ? asText(e.detail) || 'Other' : e.level}
                          {e.year ? ` · ${e.year}` : ''}
                          {e.percentage ? ` · ${e.percentage}%` : ''}
                        </Text>
                        <Text style={styles.entrySub} numberOfLines={2}>{e.college || '—'}</Text>
                      </View>
                      <TouchableOpacity style={styles.miniBtn} onPress={() => openEduEdit(i)} hitSlop={6}>
                        <Text style={styles.miniBtnText}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.miniBtn, styles.miniBtnDanger]}
                        onPress={() => deleteEdu(i)}
                        hitSlop={6}
                      >
                        <Text style={[styles.miniBtnText, styles.miniBtnTextDanger]}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </SectionCard>

              {/* ── Work Experience (Experienced only) ── */}
              {experienceType === 'experienced' ? (
                <SectionCard title="Work Experience">
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Total Experience</Text>
                    <Text style={styles.totalValue}>{totalExperienceLabel(profileRef.current)}</Text>
                  </View>
                  <Text style={styles.totalHint}>Auto-calculated from your dates below.</Text>

                  <View style={styles.currentBlock}>
                    <View style={styles.blockHead}>
                      <Text style={styles.blockTitle}>Current Company</Text>
                      <TouchableOpacity style={styles.miniBtn} onPress={openCurrent} hitSlop={6}>
                        <Text style={styles.miniBtnText}>Edit</Text>
                      </TouchableOpacity>
                    </View>
                    {profileRef.current.currentCompany ? (
                      <>
                        <Text style={styles.entryTitle}>{profileRef.current.currentRole || '—'}</Text>
                        <Text style={styles.entrySub}>{profileRef.current.currentCompany}</Text>
                        <Text style={styles.entryDates}>
                          {fmtMY(profileRef.current.currentStartDate)} – Present
                          {' · '}
                          {(() => {
                            const s = parseMonth(profileRef.current.currentStartDate || '');
                            const n = s ? monthsInclusive(s, nowYM()) : null;
                            return n ? durationLabel(n) : '—';
                          })()}
                        </Text>
                      </>
                    ) : (
                      <Text style={styles.emptyText}>Add your current company — it runs till “Present”.</Text>
                    )}
                  </View>

                  <View style={styles.blockHead}>
                    <Text style={styles.blockTitle}>Previous Companies</Text>
                    <TouchableOpacity style={styles.miniBtn} onPress={openExpAdd} hitSlop={6}>
                      <Text style={styles.miniBtnText}>+ Add</Text>
                    </TouchableOpacity>
                  </View>
                  {prevCompanies.length === 0 ? (
                    <Text style={styles.emptyText}>
                      Add earlier companies — duration is calculated automatically from the dates.
                    </Text>
                  ) : (
                    prevCompanies.map((e, i) => {
                      const s = parseMonth(e.start);
                      const en = parseMonth(e.end);
                      const n = s && en ? monthsInclusive(s, en) : null;
                      return (
                        <View key={e.id} style={styles.entryRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.entryTitle}>{e.role || '—'}</Text>
                            <Text style={styles.entrySub}>{e.company}</Text>
                            <Text style={styles.entryDates}>
                              {fmtMY(e.start)} – {fmtMY(e.end)}
                              {n ? ` · ${durationLabel(n)}` : ''}
                            </Text>
                          </View>
                          <TouchableOpacity style={styles.miniBtn} onPress={() => openExpEdit(i)} hitSlop={6}>
                            <Text style={styles.miniBtnText}>Edit</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.miniBtn, styles.miniBtnDanger]}
                            onPress={() => deleteExp(i)}
                            hitSlop={6}
                          >
                            <Text style={[styles.miniBtnText, styles.miniBtnTextDanger]}>Delete</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })
                  )}
                </SectionCard>
              ) : null}
            </>
          ) : null}

          <TouchableOpacity
            disabled={saving || loading}
            onPress={() => void save()}
            style={[styles.cta, (saving || loading) && { opacity: 0.6 }]}
          >
            <Text style={styles.ctaText}>{saving ? 'Saving…' : 'Save Changes'}</Text>
          </TouchableOpacity>
          <Text style={styles.note}>
            Email and account type stay fixed — they protect your plan, purchases and saved jobs.
          </Text>
          {savingProfile ? <Text style={styles.savingNote}>Saving profile details…</Text> : null}
          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Personal Details sheet ── */}
      <Sheet
        visible={personalOpen}
        title="Personal Details"
        onClose={() => setPersonalOpen(false)}
        footer={<FooterBar saveLabel="Save Details" onSave={savePersonal} onCancel={() => setPersonalOpen(false)} />}
      >
        <Field label="Date of birth (DD/MM/YYYY)">
          <TextInput
            value={pDob}
            onChangeText={setPDob}
            placeholder="12/04/2001"
            placeholderTextColor="#94a3b8"
            keyboardType="numbers-and-punctuation"
            style={styles.input}
          />
          {(() => {
            const iso = parseDobIso(pDob);
            const a = ageFromDob(iso ?? undefined);
            return iso && a !== null ? (
              <Text style={styles.autoHint}>Age: {a} yrs (calculated automatically)</Text>
            ) : null;
          })()}
        </Field>
        <Field label="Gender">
          <Segmented value={pGender} options={['Male', 'Female', 'Other']} onChange={setPGender} />
        </Field>
        <Field label="City *">
          <TextInput value={pCity} onChangeText={setPCity} placeholder="e.g. Bengaluru" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
        </Field>
        <Field label="State *">
          <TextInput value={pState} onChangeText={setPState} placeholder="e.g. Karnataka" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
        </Field>
        <Field label="Preferred HQ / work location">
          <TextInput value={pHq} onChangeText={setPHq} placeholder="e.g. Bengaluru, Hyderabad" placeholderTextColor="#94a3b8" style={styles.input} />
        </Field>
        <Field label="Two-wheeler">
          <Segmented value={pTwo} options={['Yes', 'No']} onChange={setPTwo} />
        </Field>
        <Field label="Driving licence">
          <Segmented value={pLic} options={['Yes', 'No']} onChange={setPLic} />
        </Field>
        <Field label="Willing to relocate">
          <Segmented value={pReloc} options={['Yes', 'No']} onChange={setPReloc} />
        </Field>
        <Field label="Languages (comma separated)">
          <TextInput
            value={pLangs}
            onChangeText={setPLangs}
            placeholder="Kannada, Hindi, English"
            placeholderTextColor="#94a3b8"
            style={styles.input}
            autoCapitalize="words"
          />
        </Field>
      </Sheet>

      {/* ── Current Company sheet ── */}
      <Sheet
        visible={currentOpen}
        title="Current Company"
        onClose={() => setCurrentOpen(false)}
        footer={<FooterBar saveLabel="Save Current Company" onSave={saveCurrent} onCancel={() => setCurrentOpen(false)} />}
      >
        <Field label="Role / designation">
          <TextInput value={cRole} onChangeText={setCRole} placeholder="e.g. MR / ASM" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
        </Field>
        <Field label="Company *">
          <TextInput value={cCompany} onChangeText={setCCompany} placeholder="e.g. Cipla Ltd" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
        </Field>
        <Field label="Joining month (MM/YYYY)">
          <TextInput
            value={cStart}
            onChangeText={setCStart}
            placeholder="03/2024"
            placeholderTextColor="#94a3b8"
            keyboardType="numbers-and-punctuation"
            style={styles.input}
          />
          <Text style={styles.autoHint}>This job runs till “Present”.</Text>
        </Field>
      </Sheet>

      {/* ── Education sheet ── */}
      <Sheet
        visible={eduModal !== null}
        title={eduModal && eduModal.index >= 0 ? 'Edit Education' : 'Add Education'}
        onClose={() => setEduModal(null)}
        footer={eduModal ? <FooterBar saveLabel={eduModal.index >= 0 ? 'Update Education' : 'Add Education'} onSave={saveEdu} onCancel={() => setEduModal(null)} /> : undefined}
      >
        {eduModal ? (
          <>
            <Field label="Level">
              <ChipPicker
                value={eduModal.level}
                options={EDU_LEVELS}
                onChange={(v) => setEduModal({ ...eduModal, level: v as EduLevel })}
              />
            </Field>
            <Field label={eduInstituteLabel(eduModal.level)}>
              <TextInput
                value={eduModal.college}
                onChangeText={(t) => setEduModal({ ...eduModal, college: t })}
                placeholder={eduInstitutePlaceholder(eduModal.level)}
                placeholderTextColor="#94a3b8"
                style={styles.input}
                autoCapitalize="words"
              />
            </Field>
            {eduModal.level === 'Other' ? (
              <Field label="Course / details *">
                <TextInput
                  value={eduModal.detail}
                  onChangeText={(t) => setEduModal({ ...eduModal, detail: t })}
                  placeholder="e.g. D.Pharm, B.Ed, Tally certification"
                  placeholderTextColor="#94a3b8"
                  style={styles.input}
                  autoCapitalize="words"
                />
              </Field>
            ) : null}
            <Field label="Year of passing">
              <TextInput
                value={eduModal.year}
                onChangeText={(t) => setEduModal({ ...eduModal, year: t })}
                placeholder="2023"
                placeholderTextColor="#94a3b8"
                keyboardType="number-pad"
                maxLength={4}
                style={styles.input}
              />
            </Field>
            <Field label="Percentage">
              <TextInput
                value={eduModal.percentage}
                onChangeText={(t) => setEduModal({ ...eduModal, percentage: t })}
                placeholder="e.g. 78"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                style={styles.input}
              />
            </Field>
          </>
        ) : null}
      </Sheet>

      {/* ── Previous Company sheet ── */}
      <Sheet
        visible={expModal !== null}
        title={expModal && expModal.index >= 0 ? 'Edit Previous Company' : 'Add Previous Company'}
        onClose={() => setExpModal(null)}
        footer={expModal ? <FooterBar saveLabel={expModal.index >= 0 ? 'Update Company' : 'Add Company'} onSave={saveExp} onCancel={() => setExpModal(null)} /> : undefined}
      >
        {expModal ? (
          <>
            <Field label="Role / designation">
              <TextInput value={expModal.role} onChangeText={(t) => setExpModal({ ...expModal, role: t })} placeholder="e.g. MR" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
            </Field>
            <Field label="Company *">
              <TextInput value={expModal.company} onChangeText={(t) => setExpModal({ ...expModal, company: t })} placeholder="e.g. Abbott India" placeholderTextColor="#94a3b8" style={styles.input} autoCapitalize="words" />
            </Field>
            <Field label="Start month (MM/YYYY) *">
              <TextInput
                value={expModal.start}
                onChangeText={(t) => setExpModal({ ...expModal, start: t })}
                placeholder="03/2021"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                style={styles.input}
              />
            </Field>
            <Field label="End month (MM/YYYY) *">
              <TextInput
                value={expModal.end}
                onChangeText={(t) => setExpModal({ ...expModal, end: t })}
                placeholder="06/2023"
                placeholderTextColor="#94a3b8"
                keyboardType="numbers-and-punctuation"
                style={styles.input}
              />
              {(() => {
                const s = parseMonth(expModal.start);
                const e = parseMonth(expModal.end);
                const n = s && e ? monthsInclusive(s, e) : null;
                return n && n >= 1 ? (
                  <Text style={styles.autoHint}>Duration: {durationLabel(n)}</Text>
                ) : n !== null && n < 1 ? (
                  <Text style={styles.autoHintError}>End month must be after start month.</Text>
                ) : null;
              })()}
            </Field>
          </>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

function SectionCard({
  title, action, onAction, children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {action && onAction ? (
          <TouchableOpacity style={styles.miniBtn} onPress={onAction} hitSlop={6}>
            <Text style={styles.miniBtnText}>{action}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '900' },
  body: { padding: 16, gap: 8 },
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1,
    borderColor: colors.border, padding: 16, flexDirection: 'row',
    alignItems: 'center', gap: 14, marginBottom: 6,
  },
  avatar: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primarySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 24, fontWeight: '900', color: colors.primary },
  cardInfo: { flex: 1 },
  cardEmail: { fontSize: 15, fontWeight: '800', color: colors.text },
  cardMeta: { marginTop: 3, fontSize: 12.5, color: colors.textMuted, fontWeight: '600' },
  label: { fontSize: 12, fontWeight: '800', color: '#334155', marginTop: 6 },
  reqStar: { color: '#DC2626', fontWeight: '900', fontSize: 13 },
  reqLegend: { fontSize: 11.5, fontWeight: '800', color: '#64748B', marginTop: 2 },
  completeCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    padding: 14,
    gap: 6,
  },
  completeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  completeTitle: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  completePct: { fontSize: 15, fontWeight: '900', color: colors.primary },
  missingLine: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#b45309',
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  completeSub: { fontSize: 11.5, fontWeight: '700', color: '#475569', marginTop: 3 },
  completeOk: { fontSize: 12, fontWeight: '800', color: '#15803d', marginTop: 3 },
  gapRow: { fontSize: 12, fontWeight: '600', color: '#b45309' },
  barTrack: { height: 7, borderRadius: 999, backgroundColor: '#e2e8f0', overflow: 'hidden' },
  barFill: { height: 7, borderRadius: 999, backgroundColor: colors.primary },
  smallSave: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 8,
  },
  smallSaveText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  input: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: '#0f172a',
  },
  inputLocked: { backgroundColor: '#f1f5f9', color: '#64748b' },
  roleRow: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 11, gap: 4,
  },
  roleChip: { fontSize: 14.5, fontWeight: '900', color: '#0369a1' },
  roleHint: { fontSize: 11.5, color: '#94a3b8', fontWeight: '600' },
  cta: {
    backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 15,
    alignItems: 'center', marginTop: 14,
  },
  ctaText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  note: { fontSize: 11.5, color: '#94a3b8', textAlign: 'center', lineHeight: 16, fontWeight: '600', marginTop: 8 },
  savingNote: { fontSize: 11.5, color: '#0284c7', textAlign: 'center', fontWeight: '700', marginTop: 4 },

  /* section cards */
  sectionCard: {
    backgroundColor: '#fff', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: 14, marginTop: 8, gap: 8,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 15, fontWeight: '900', color: '#0f172a', flex: 1 },
  sectionHint: { fontSize: 11.5, color: '#64748b', fontWeight: '600', lineHeight: 16 },
  emptyText: { fontSize: 12.5, color: '#94a3b8', fontWeight: '600', lineHeight: 17 },

  /* segmented */
  segWrap: {
    flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 999, padding: 3, gap: 4,
  },
  segBtn: {
    flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center',
  },
  segBtnActive: { backgroundColor: '#0284c7' },
  segText: { fontSize: 13.5, fontWeight: '800', color: '#475569' },
  segTextActive: { color: '#fff' },

  /* chip picker (wrapping) */
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#f1f5f9',
  },
  chipActive: { backgroundColor: '#eff6ff', borderColor: '#0284c7' },
  chipText: { fontSize: 13, fontWeight: '800', color: '#475569' },
  chipTextActive: { color: '#0284c7' },

  /* summary rows */
  sRow: {
    flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: 12, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f1f5f9',
  },
  sLabel: { fontSize: 12.5, color: '#64748b', fontWeight: '700', width: 118 },
  sValue: { flex: 1, fontSize: 13, color: '#0f172a', fontWeight: '700', textAlign: 'right' },

  /* list entries */
  entryRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#f8fafc',
    borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 10,
  },
  entryTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  entrySub: { fontSize: 12.5, color: '#475569', fontWeight: '600', marginTop: 1 },
  entryDates: { fontSize: 11.5, color: '#0284c7', fontWeight: '700', marginTop: 3 },
  miniBtn: {
    backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  miniBtnText: { fontSize: 11.5, fontWeight: '900', color: '#0284c7' },
  miniBtnDanger: { backgroundColor: '#fef2f2' },
  miniBtnTextDanger: { color: '#dc2626' },

  /* work experience */
  totalRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#f0f9ff', borderColor: '#bae6fd', borderWidth: 1, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  totalLabel: { fontSize: 12.5, fontWeight: '800', color: '#0369a1' },
  totalValue: { fontSize: 14, fontWeight: '900', color: '#0369a1' },
  totalHint: { fontSize: 10.5, color: '#94a3b8', fontWeight: '600', marginTop: -2 },
  currentBlock: {
    borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 10, gap: 2,
    backgroundColor: '#f8fafc',
  },
  blockHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  blockTitle: { fontSize: 12, fontWeight: '900', color: '#64748b', flex: 1 },

  /* modal sheets */
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,6,23,0.55)' },
  sheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22,
    maxHeight: '88%', paddingBottom: 24,
  },
  sheetHandleWrap: { alignItems: 'center', paddingTop: 10 },
  sheetHandle: { width: 44, height: 5, borderRadius: 3, backgroundColor: '#cbd5e1' },
  sheetHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
  },
  sheetTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  sheetClose: { fontSize: 18, color: '#64748b', fontWeight: '800', paddingHorizontal: 6 },
  sheetBody: { paddingHorizontal: 16, gap: 12, paddingBottom: 8 },
  sheetScroll: { flexShrink: 1 },
  sheetFooter: { paddingHorizontal: 16, paddingTop: 8 },
  fLabel: { fontSize: 11.5, fontWeight: '800', color: '#334155', marginBottom: 6 },
  autoHint: { fontSize: 11.5, color: '#0284c7', fontWeight: '700', marginTop: 6 },
  autoHintError: { fontSize: 11.5, color: '#dc2626', fontWeight: '700', marginTop: 6 },

  /* footer action bar inside sheets */
  footerBar: { flexDirection: 'row', gap: 10, paddingTop: 4 },
  footerCancel: {
    flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 999,
    backgroundColor: '#f1f5f9',
  },
  footerCancelText: { color: '#475569', fontWeight: '900', fontSize: 14 },
  footerSave: {
    flex: 2, alignItems: 'center', paddingVertical: 14, borderRadius: 999,
    backgroundColor: '#0284c7',
  },
  footerSaveText: { color: '#fff', fontWeight: '900', fontSize: 14 },
});
