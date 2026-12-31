import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
import { SafeAreaView } from 'react-native-safe-area-context';

import { JOB_ROLES, OTHER_ROLE, resolveRole, roleOptionsFor } from '@/lib/jobRoles';

/**
 * Edit mode (owner ask): a recruiter changes a vacancy THEY posted.
 *
 * `?edit=<record_id>&collection=jobs|pending_jobs&live=1`. Saving calls
 * update_own_vacancy, which re-checks on the server that the record's own contact
 * number belongs to this member and only accepts the fields below — so a live listing
 * keeps its verified/approved state and cannot be moved to another member.
 */
type EditParams = { edit?: string; collection?: string; live?: string };

/** "Hyderabad - Kukatpally; Bengaluru - Jayanagar" → the form's HQ rows. */
const hqsFromHq = (hq: string): Hq[] => {
  const parts = String(hq || '')
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [city, ...rest] = p.split(' - ');
      return { city: (city ?? '').trim(), area: rest.join(' - ').trim() };
    })
    .filter((h) => h.city);
  return parts.length > 0 ? parts : [{ city: '', area: '' }];
};

/** Stored contactPerson is "Name - Manager"; recover both halves. */
const contactFromStored = (value: string, phone: string): { person: string; type: string; phone: string } => {
  const [head, ...tail] = String(value || '').split(' - ');
  const tag = tail.join(' - ').trim().toUpperCase();
  const type =
    CONTACT_TYPES.find((c) => c.toUpperCase().startsWith(tag)) ??
    (CONTACT_TYPES.find((c) => c.toUpperCase() === tag) ?? 'Manager');
  return { person: (head ?? '').trim(), type, phone };
};

/** Vacancy payload → editable form. Unknown keys are ignored, not guessed at. */
const formFromPayload = (p: Record<string, unknown>): Form => {
  const str = (k: string) => (typeof p[k] === 'string' ? String(p[k]) : p[k] == null ? '' : String(p[k]));
  const phone = str('phone') || str('mobile');
  const contact = contactFromStored(str('contactPerson'), phone);
  const role = str('type');
  return {
    company: str('company'),
    title: str('title') || EMPTY.title,
    division: str('division'),
    type: role || EMPTY.type,
    state: str('state') || EMPTY.state,
    hqs: hqsFromHq(str('hq') || str('location')),
    exp: str('exp') || EMPTY.exp,
    ctc: str('ctc'),
    vacancies: str('vacancies') || '1',
    qual: str('qual') || EMPTY.qual,
    desc: str('desc'),
    contactType: contact.type,
    contactPerson: contact.person,
    phone: contact.phone,
    email: str('email'),
    urgent: p.urgent === true || str('urgent') === 'true',
  };
};

/** Exactly the keys update_own_vacancy will accept — nothing else leaves the device. */
type VacancyPatch = Record<string, string | number | boolean | undefined>;

const patchFromForm = (form: Form, otherRole: string): VacancyPatch => {
  return {
  company: form.company.trim(),
  title: form.title.trim() || 'Medical Representative',
  division: form.division.trim() || `${form.company.trim()} — General Division`,
  hq: form.hqs
    .map((h) => (h.area.trim() ? `${h.city.trim()} - ${h.area.trim()}` : h.city.trim()))
    .filter((c) => c)
    .join('; '),
  state: form.state,
  exp: form.exp,
  ctc: form.ctc.trim(),
  qual: form.qual.trim() || 'B.Pharm / B.Sc',
  type: resolveRole(form.type, otherRole),
  desc: form.desc.trim(),
  vacancies: Math.max(1, parseInt(form.vacancies, 10) || 1),
  contactPerson: `${form.contactPerson.trim().split(' - ')[0].trim()} - ${form.contactType.split(' ')[0]}`,
  phone: form.phone.trim(),
    email: form.email.trim().toLowerCase(),
    urgent: form.urgent,
  };
};
// All 28 states of India (+ Delhi so UT vacancies stay selectable) and All India
// for multi-state roles — dropdown instead of the old 11-chip shortcut list.
const STATES = [
  'All India',
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim',
  'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const EXP_OPTIONS = [
  'Fresher', 'Minimum 6 months', '0-2 yrs (Freshers can apply)', '0.5-2 yrs', '1-3 yrs',
  '1-4 yrs', '2-5 yrs', '3-6 yrs', '4-7 yrs', '5-8 yrs', '6-10 yrs', '8-12 yrs',
  '10-15 yrs', '12-18 yrs', '15+ yrs',
];
const CONTACT_TYPES = ['Manager', 'RBM (Regional Business Manager)', 'ZSM (Zonal Sales Manager)', 'HR'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** update_own_vacancy answers with a code, so the member is told what actually failed. */
const EDIT_ERRORS: Record<string, string> = {
  not_owner: 'Only the recruiter who posted this vacancy can change it.',
  not_found: 'That vacancy is no longer in your list — it may have been approved or removed.',
  bad_phone: 'Enter a valid 10-digit contact mobile number (starting 6-9).',
  nothing_to_change: 'Nothing was changed — every field you edited came back empty.',
  forbidden: 'This sign-in cannot edit vacancies. Sign in as the Recruiter who posted it.',
  failed: 'The server did not accept the change. Please try again.',
};

type Hq = { city: string; area: string };

type Form = {
  company: string; title: string; division: string; type: string; state: string;
  hqs: Hq[]; exp: string; ctc: string; vacancies: string;
  qual: string; desc: string; contactType: string; contactPerson: string;
  phone: string; email: string; urgent: boolean;
};

const EMPTY: Form = {
  company: '', title: 'Medical Representative', division: '', type: 'Field MR',
  state: 'Telangana', hqs: [{ city: '', area: '' }], exp: '0-2 yrs (Freshers can apply)',
  ctc: '', vacancies: '1', qual: 'B.Pharm / B.Sc / D.Pharm', desc: '',
  contactType: 'Manager', contactPerson: '', phone: '', email: '', urgent: false,
};

export default function PostVacancyScreen() {
  const { session } = useAuth();
  const params = useLocalSearchParams<EditParams>();
  const editId = String(params.edit ?? '').trim();
  const editCollection: 'jobs' | 'pending_jobs' = params.collection === 'jobs' ? 'jobs' : 'pending_jobs';
  const editing = editId.length > 0;
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  // only used when Role = Others
  const [otherRole, setOtherRole] = useState('');
  const [loadingRecord, setLoadingRecord] = useState(editing);
  // The number this vacancy was loaded with, and the member's own account numbers: an
  // edit that does not touch the contact keeps the stored value as-is (so an older
  // listing with an unusual number stays editable), and a listing that is not theirs is
  // never opened for editing in the first place.
  const loadedPhoneRef = useRef('');
  const myNumbersRef = useRef<string[]>([]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const setHq = (index: number, patch: Partial<Hq>) =>
    setForm((f) => ({
      ...f,
      hqs: f.hqs.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    }));

  const addHq = () => setForm((f) => ({ ...f, hqs: [...f.hqs, { city: '', area: '' }] }));

  // Pull the recruiter's own submission into the form. The record is read through the
  // same RPC the lists use, so an id that is not theirs simply is not there.
  useEffect(() => {
    if (!editing) return;
    let active = true;
    void (async () => {
      try {
        const [mine, records] = await Promise.all([
          supabase.rpc('list_auth_profiles_for_current_user'),
          supabase.rpc('list_app_sync_records', { p_collection_key: editCollection }),
        ]);
        const own = Array.isArray(mine.data) ? (mine.data as { mobile?: string }[]) : [];
        myNumbersRef.current = own
          .map((r) => String(r.mobile ?? '').replace(/\D/g, '').slice(-10))
          .filter((d) => d.length === 10);
        if (records.error) throw records.error;
        const rows = Array.isArray(records.data)
          ? (records.data as { record_id: string; payload: Record<string, unknown> }[])
          : [];
        const row = rows.find((r) => r.record_id === editId);
        if (!active) return;
        if (!row) {
          setLoadingRecord(false);
          Alert.alert(
            'Vacancy not found',
            'It may have been approved, deleted, or it belongs to another posting. Open My Vacancies and pick it again.',
            [{ text: 'OK', onPress: () => router.back() }],
          );
          return;
        }
        const loaded = formFromPayload(row.payload ?? {});
        const storedNumber = String(
          (row.payload ?? {}).mobile ?? (row.payload ?? {}).phone ?? loaded.phone ?? '',
        )
          .replace(/\D/g, '')
          .slice(-10);
        // Same identity rule the server applies to the save: the vacancy's own contact
        // number must be one of this member's account numbers.
        if (storedNumber.length !== 10 || !myNumbersRef.current.includes(storedNumber)) {
          setLoadingRecord(false);
          Alert.alert(
            'Not your vacancy',
            'Only the recruiter who posted a vacancy can change it. Open My Vacancies to see your own listings.',
            [{ text: 'OK', onPress: () => router.back() }],
          );
          return;
        }
        loadedPhoneRef.current = storedNumber;
        setForm(loaded);
        // A stored role outside the standard list is editable as-is (roleOptionsFor
        // keeps it visible); nothing else needs mapping back into the picker.
        if (loaded.type && !(JOB_ROLES as readonly string[]).includes(loaded.type) && loaded.type !== OTHER_ROLE) {
          setOtherRole('');
        }
        setLoadingRecord(false);
      } catch (e) {
        if (!active) return;
        setLoadingRecord(false);
        Alert.alert(
          'Could not load this vacancy',
          e instanceof Error ? e.message : 'Please try again, or delete and post it again instead.',
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [editing, editId, editCollection]);

  const removeHq = (index: number) =>
    setForm((f) => ({ ...f, hqs: f.hqs.filter((_, i) => i !== index) }));

  const submit = useCallback(async () => {
    if (!form.company.trim() || !form.ctc.trim() || !form.contactPerson.trim() || !form.phone.trim() || !form.email.trim()) {
      Alert.alert('Missing details', 'Please fill Company, CTC, Contact Person Name, Contact Mobile Number and Contact Email.');
      return;
    }
    if (form.hqs.length === 0 || form.hqs.some((h) => !h.city.trim())) {
      Alert.alert('HQ required', 'HQ (City) is mandatory — fill the city for every HQ you added.');
      return;
    }
    if (!EMAIL_RE.test(form.email.trim())) {
      Alert.alert('Invalid email', 'Please enter a valid contact email (e.g. hr@company.com).');
      return;
    }
    setBusy(true);
    try {
      // ── EDIT MODE: change the recruiter's own posting, then leave ────────────────
      if (editing) {
        const patch = patchFromForm(form, otherRole);
        const tappedNumber = String(patch.phone ?? '').replace(/\D/g, '').slice(-10);
        if (loadedPhoneRef.current && tappedNumber === loadedPhoneRef.current) {
          // The hiring number is unchanged, so it is left exactly as stored — the contact
          // stays the ownership key and can never be moved to another member.
          delete patch.phone;
          delete patch.mobile;
        }
        const { data, error } = await supabase.rpc('update_own_vacancy', {
          p_collection_key: editCollection,
          p_record_id: editId,
          p_patch: patch,
        });
        if (error) throw new Error(error.message);
        const result = String(data ?? 'failed');
        if (result !== 'ok') throw new Error(EDIT_ERRORS[result] ?? 'The server did not accept the change.');
        Alert.alert(
          'Vacancy updated ✅',
          editCollection === 'jobs'
            ? 'Saved — the live listing now shows your changes.'
            : 'Saved — it still goes LIVE after Admin (M Divakar Reddy) approves it.',
          [{ text: 'OK', onPress: () => router.back() }],
        );
        return;
      }
      const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
      const own = Array.isArray(profiles) && profiles.length > 0 ? (profiles[0] as { role: string; name: string }) : null;
      const posterRole = own?.role === 'seeker' ? 'seeker' : own?.role === 'recruiter' ? 'recruiter' : 'seeker';
      const contactName = form.contactPerson.trim().split(' - ')[0].trim();
      const posterName = own?.name?.trim() || contactName;
      const hqValue = form.hqs
        .map((h) => (h.area.trim() ? `${h.city.trim()} - ${h.area.trim()}` : h.city.trim()))
        .join('; ');
      const firstCity = form.hqs[0].city.trim();
      const recordId = `pending-${Date.now()}`;
      const payload = {
        id: recordId,
        company: form.company.trim(),
        color: '#0284c7',
        division: form.division.trim() || `${form.company.trim()} — General Division`,
        title: form.title.trim() || 'Medical Representative',
        hq: hqValue,
        state: form.state,
        exp: form.exp,
        ctc: form.ctc.trim(),
        vacancies: Math.max(1, parseInt(form.vacancies, 10) || 1),
        qual: form.qual.trim() || 'B.Pharm / B.Sc',
        type: resolveRole(form.type, otherRole),
        posted: 'Pending approval',
        verified: false,
        urgent: form.urgent,
        hot: false,
        desc:
          form.desc.trim() ||
          `Opening at ${form.company.trim()} for ${firstCity} HQ. Submitted by a ${posterRole === 'seeker' ? 'Job Seeker' : 'Recruiter'} member — under verification by M Divakar Reddy.`,
        contactPerson: `${contactName} - ${form.contactType.split(' ')[0]}`,
        phone: form.phone.trim(),
        // list_app_sync_records('pending_jobs') returns a submission only to the member
        // whose app_accounts mobile/email it matches, so the contact number has to
        // travel under 'mobile' as well — without it the recruiter who just posted a
        // vacancy sees an empty "Pending for Approval" tab.
        mobile: form.phone.replace(/\D/g, '').slice(-10),
        email: form.email.trim().toLowerCase(),
        skills: ['Doctor Calling', 'RCPA', 'Stockist Handling'],
        perks: ['TA/DA', 'Incentives', 'Mobile Allowance'],
        postedBy: posterName,
        postedByRole: posterRole,
        submittedAt: formatStamp(),
        submittedBy: posterName,
        submittedByRole: posterRole,
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'pending_jobs',
        p_record_id: recordId,
        p_position: 0,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      Alert.alert(
        'Vacancy submitted! ✅',
        'It will go LIVE after Admin (M Divakar Reddy) approval.',
        [{ text: 'OK', onPress: () => router.back() }],
      );
      setForm(EMPTY);
    } catch (e) {
      Alert.alert('Could not submit', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }, [form, otherRole, editing, editId, editCollection, session?.user.email]);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{editing ? 'Edit Vacancy' : 'Post a Vacancy'}</Text>
        <View style={styles.headerBadge}>
          <Text style={styles.headerBadgeText}>{editing ? 'EDIT' : 'FREE'}</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro}>
            {editing
              ? 'Fix any field and save — this is your own vacancy, so it stays yours. Admin approval is not repeated for a live listing.'
              : 'Submit free — every vacancy goes LIVE only after Admin approval by M Divakar Reddy. No Job Seeker plan is needed to post.'}
          </Text>
          {editing ? (
            <View style={styles.editNotice}>
              <Text style={styles.editNoticeText}>
                Editing {editCollection === 'jobs' ? 'a LIVE vacancy' : 'a submission awaiting approval'} •
                only you can change it
              </Text>
            </View>
          ) : null}
          {loadingRecord ? (
            <Text style={styles.intro}>Loading your vacancy…</Text>
          ) : null}

          <Field label="Company Name *" value={form.company} onChangeText={(t) => set('company', t)} placeholder="e.g. Sun Pharma" />
          <Field label="Job Title" value={form.title} onChangeText={(t) => set('title', t)} placeholder="Medical Representative" />
          <Field label="Division" value={form.division} onChangeText={(t) => set('division', t)} placeholder="e.g. Cardio Diabetic" />

          <SelectField
            label="Role"
            value={form.type}
            options={roleOptionsFor(form.type)}
            onChange={(v) => {
              set('type', v);
              if (v !== OTHER_ROLE) setOtherRole('');
            }}
          />
          {form.type === OTHER_ROLE ? (
            <TextInput
              value={otherRole}
              onChangeText={setOtherRole}
              style={styles.input}
              placeholder="Mention the role, e.g. District Manager"
              placeholderTextColor="#94a3b8"
              maxLength={40}
            />
          ) : null}
          <SelectField label="State" value={form.state} options={STATES} onChange={(v) => set('state', v)} />

          <Text style={styles.label}>City *</Text>
          {form.hqs.map((hq, i) => (
            <View key={`hq-${i}`} style={styles.hqRow}>
              <TextInput
                value={hq.city}
                onChangeText={(t) => setHq(i, { city: t })}
                placeholder="e.g. Hyderabad"
                placeholderTextColor="#94a3b8"
                style={[styles.input, styles.hqInput]}
              />
              <TextInput
                value={hq.area}
                onChangeText={(t) => setHq(i, { area: t })}
                placeholder="HQ Area (optional)"
                placeholderTextColor="#94a3b8"
                style={[styles.input, styles.hqInput]}
              />
              {form.hqs.length > 1 ? (
                <TouchableOpacity
                  onPress={() => removeHq(i)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.hqRemove}
                  accessibilityLabel="Remove this HQ"
                >
                  <Text style={styles.hqRemoveText}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
          <TouchableOpacity onPress={addHq} style={styles.hqAdd} activeOpacity={0.75}>
            <Text style={styles.hqAddText}>＋ Add another HQ</Text>
          </TouchableOpacity>

          <Text style={styles.label}>Experience Required</Text>
          <View style={styles.chips}>
            {EXP_OPTIONS.map((e) => (
              <TouchableOpacity key={e} onPress={() => set('exp', e)} style={[styles.chip, form.exp === e && styles.chipOn]}>
                <Text style={[styles.chipText, form.exp === e && styles.chipTextOn]}>{e}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Field label="CTC / Salary *" value={form.ctc} onChangeText={(t) => set('ctc', t)} placeholder="e.g. ₹3.5 - 4.5 LPA + TA/DA" />
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="No. of Openings" value={form.vacancies} onChangeText={(t) => set('vacancies', t)} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Qualification" value={form.qual} onChangeText={(t) => set('qual', t)} />
            </View>
          </View>
          <Field label="Job Description" value={form.desc} onChangeText={(t) => set('desc', t)} placeholder="Role details, HQ coverage, requirements…" multiline />

          <View style={styles.urgentRow}>
            <Text style={styles.label}>Mark as Urgent Hiring</Text>
            <Switch value={form.urgent} onValueChange={(v) => set('urgent', v)} trackColor={{ true: '#f59e0b', false: '#cbd5e1' }} />
          </View>

          <Text style={styles.groupLabel}>HIRING CONTACT</Text>
          <Text style={styles.label}>Contact Person Type *</Text>
          <View style={styles.chips}>
            {CONTACT_TYPES.map((c) => (
              <TouchableOpacity key={c} onPress={() => set('contactType', c)} style={[styles.chip, form.contactType === c && styles.chipOn]}>
                <Text style={[styles.chipText, form.contactType === c && styles.chipTextOn]}>{c.split(' ')[0]}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Field label="Contact Person Name *" value={form.contactPerson} onChangeText={(t) => set('contactPerson', t)} placeholder="e.g. Ramesh Reddy" />
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="Contact Mobile *" value={form.phone} onChangeText={(t) => set('phone', t)} placeholder="98XXX XXXXX" keyboardType="phone-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Contact Email *" value={form.email} onChangeText={(t) => set('email', t)} placeholder="hr@company.com" keyboardType="email-address" />
            </View>
          </View>

          <TouchableOpacity
            disabled={busy || loadingRecord}
            onPress={() => void submit()}
            style={[styles.cta, (busy || loadingRecord) && { opacity: 0.6 }]}
          >
            <Text style={styles.ctaText}>
              {busy ? 'Saving…' : editing ? 'Save Changes' : 'Submit for Admin Approval'}
            </Text>
          </TouchableOpacity>
          <Text style={styles.note}>
            {editing
              ? 'The approved listing keeps its ✓ Verified status; only the vacancy fields you can see here are replaced.'
              : 'Contact details stay masked from Job Seekers until Admin approves and the reveal rules apply.'}
          </Text>
          <View style={{ height: 44 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label, value, onChangeText, placeholder, keyboardType = 'default', multiline,
}: {
  label: string; value: string; onChangeText: (t: string) => void; placeholder?: string;
  keyboardType?: 'default' | 'phone-pad' | 'email-address' | 'numeric'; multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        keyboardType={keyboardType}
        multiline={multiline}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'words'}
        style={[styles.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]}
      />
    </View>
  );
}

/** Press-to-open dropdown (works on native + web without a picker package). */
function SelectField({
  label, value, options, onChange,
}: {
  label: string; value: string; options: string[]; onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        onPress={() => setOpen((o) => !o)}
        style={[styles.selectBtn, open && styles.selectBtnOn]}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
      >
        <Text style={styles.selectValue} numberOfLines={1}>
          {value}
        </Text>
        <Text style={styles.selectCaret}>{open ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {open ? (
        <View style={styles.selectMenu}>
          <ScrollView style={styles.selectScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {options.map((opt) => {
              const on = opt === value;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => {
                    onChange(opt);
                    setOpen(false);
                  }}
                  style={[styles.selectItem, on && styles.selectItemOn]}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.selectItemText, on && styles.selectItemTextOn]} numberOfLines={1}>
                    {opt}
                  </Text>
                  {on ? <Text style={styles.selectItemTick}>✓</Text> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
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
  headerBadge: { backgroundColor: '#fbbf24', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  headerBadgeText: { fontSize: 10, fontWeight: '900', color: '#0b1220' },
  body: { padding: 16, gap: 10 },
  intro: { fontSize: 12.5, color: '#475569', lineHeight: 18, fontWeight: '600' },
  groupLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 1.2, color: '#0369a1', marginTop: 8 },
  field: { gap: 5 },
  label: { fontSize: 12, fontWeight: '800', color: '#334155' },
  input: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 14.5, color: '#0f172a',
  },
  selectBtn: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 8,
  },
  selectBtnOn: { borderColor: '#0284c7' },
  selectValue: { flex: 1, fontSize: 14.5, color: '#0f172a', fontWeight: '700' },
  selectCaret: { fontSize: 11, color: '#0284c7', fontWeight: '900' },
  selectMenu: {
    backgroundColor: '#fff', borderColor: '#0284c7', borderWidth: 1.5, borderRadius: 10,
    overflow: 'hidden',
  },
  selectScroll: { maxHeight: 232 },
  selectItem: {
    paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', gap: 8,
    borderBottomWidth: 1, borderBottomColor: '#f1f5f9',
  },
  selectItemOn: { backgroundColor: '#e0f2fe' },
  selectItemText: { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '600' },
  selectItemTextOn: { color: '#0369a1', fontWeight: '900' },
  selectItemTick: { fontSize: 13, color: '#0284c7', fontWeight: '900' },
  hqRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  hqInput: { flex: 1, minWidth: 0 },
  hqRemove: {
    width: 38, height: 42, borderRadius: 10, backgroundColor: '#fef2f2',
    borderWidth: 1, borderColor: '#fecaca', alignItems: 'center', justifyContent: 'center',
  },
  hqRemoveText: { color: '#e11d48', fontSize: 15, fontWeight: '900' },
  hqAdd: {
    alignSelf: 'flex-start', borderWidth: 1.5, borderColor: '#0284c7', borderRadius: 999,
    backgroundColor: '#f0f9ff', paddingHorizontal: 14, paddingVertical: 8,
  },
  hqAddText: { color: '#0369a1', fontSize: 12.5, fontWeight: '900' },
  row2: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
  chipOn: { backgroundColor: '#0A4D8C', borderColor: '#0A4D8C' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: '#fff' },
  urgentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff7ed', borderColor: '#fed7aa', borderWidth: 1, borderRadius: 12, padding: 12 },
  cta: { backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 15, alignItems: 'center', marginTop: 8 },
  ctaText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  editNotice: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 10, padding: 10, marginTop: 2 },
  editNoticeText: { fontSize: 11.5, fontWeight: '800', color: '#1d4ed8' },
  note: { fontSize: 11.5, color: '#94a3b8', textAlign: 'center', lineHeight: 16, fontWeight: '600' },
});
