import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { AdminHeader } from '@/components/AdminHeader';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
import { SafeAreaView } from 'react-native-safe-area-context';

// Exactly the Job Seeker "Post a Vacancy" field system — same dropdowns,
// same HQ rows, same validation. Only the destination differs: admin posts
// go LIVE immediately instead of the pending-approval queue.
import { OTHER_ROLE, resolveRole, roleOptionsFor } from '@/lib/jobRoles';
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

export default function AdminPostScreen() {
  const { reload } = useJobs();
  // ?edit=<jobId> turns this form into the Admin job editor (opened from
  // Manage Vacancies or from the job's own details screen).
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const editing = Boolean(edit);
  const [form, setForm] = useState<Form>(EMPTY);
  const [otherRole, setOtherRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingJob, setLoadingJob] = useState(editing);
  // The untouched server payload, so saving keeps every key the form does not
  // show (color, skills, submittedBy, approval metadata…).
  const originalRef = useRef<Record<string, unknown>>({});

  useEffect(() => {
    if (!edit) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('list_app_sync_records', {
          p_collection_key: 'jobs',
        });
        if (error) throw new Error(error.message);
        const row = ((data ?? []) as Array<{ record_id: string; payload: Record<string, unknown> }>).find(
          (r) => r.record_id === edit,
        );
        if (!row || !active) {
          if (active) {
            Alert.alert('Job not found', 'This vacancy is no longer in the live feed.');
            router.back();
          }
          return;
        }
        const raw = row.payload;
        originalRef.current = raw;
        const txt = (v: unknown) => String(v ?? '').trim();
        const hqText = txt(raw.hq);
        const hqs: Hq[] = (hqText ? hqText.split(';') : [])
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => {
            const [city, ...rest] = part.split(' - ');
            return { city: city.trim(), area: rest.join(' - ').trim() };
          });
        const person = txt(raw.contactPerson);
        const [personName, personRole] = person.split(' - ');
        setForm({
          company: txt(raw.company),
          title: txt(raw.title) || EMPTY.title,
          division: txt(raw.division),
          type: txt(raw.type) || EMPTY.type,
          state: txt(raw.state) || EMPTY.state,
          hqs: hqs.length > 0 ? hqs : [{ city: txt(raw.hq), area: '' }],
          exp: txt(raw.exp) || EMPTY.exp,
          ctc: txt(raw.ctc),
          vacancies: String(raw.vacancies ?? '1'),
          qual: txt(raw.qual) || EMPTY.qual,
          desc: txt(raw.desc),
          contactType: txt(personRole) || txt(raw.contactType) || EMPTY.contactType,
          contactPerson: txt(personName),
          phone: txt(raw.phone),
          email: txt(raw.email),
          urgent: raw.urgent === true,
        });
      } catch (e) {
        if (active) Alert.alert('Could not load the job', e instanceof Error ? e.message : 'Please try again.');
      } finally {
        if (active) setLoadingJob(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [edit]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const setHq = (index: number, patch: Partial<Hq>) =>
    setForm((f) => ({
      ...f,
      hqs: f.hqs.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    }));

  const addHq = () => setForm((f) => ({ ...f, hqs: [...f.hqs, { city: '', area: '' }] }));

  const removeHq = (index: number) =>
    setForm((f) => ({ ...f, hqs: f.hqs.filter((_, i) => i !== index) }));

  const submit = () => {
    // Same required-field + email-format validation as the seeker form.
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

    Alert.alert(
      editing ? 'Save changes to this vacancy?' : 'Post this vacancy LIVE?',
      `${form.company} • ${form.title || 'Vacancy'} will be published to all Job Seekers immediately.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Post LIVE', style: 'default', onPress: () => void doPost() },
      ],
    );
  };

  const doPost = async () => {
    setBusy(true);
    try {
      const contactName = form.contactPerson.trim().split(' - ')[0].trim();
      const hqValue = form.hqs
        .map((h) => (h.area.trim() ? `${h.city.trim()} - ${h.area.trim()}` : h.city.trim()))
        .join('; ');
      const firstCity = form.hqs[0].city.trim();
      const payload = {
        id: editing && edit ? edit : `admin-${Date.now()}`,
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
        // On an edit, previously-saved custom text must survive, but text typed now wins.
        type: resolveRole(form.type, otherRole || (editing ? form.type : '')),
        posted: editing ? String(originalRef.current.posted ?? 'Just now') : 'Just now',
        verified: true,
        urgent: form.urgent,
        hot: true,
        desc:
          form.desc.trim() ||
          `Verified opening at ${form.company.trim()} for ${firstCity} HQ — posted directly by M Divakar Reddy (Admin).`,
        contactPerson: `${contactName} - ${form.contactType.split(' ')[0]}`,
        phone: form.phone.trim(),
        email: form.email.trim().toLowerCase(),
        skills: ['Doctor Calling', 'RCPA', 'Stockist Handling'],
        perks: ['TA/DA', 'Incentives', 'Mobile Allowance'],
        postedBy: 'M Divakar Reddy',
        postedByRole: 'admin',
        submittedAt: formatStamp(),
        submittedBy: 'M Divakar Reddy',
        submittedByRole: 'admin',
      };
      // Editing must not silently drop fields the form does not expose.
      const body = editing ? { ...originalRef.current, ...payload } : payload;
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'jobs',
        p_record_id: body.id,
        p_position: 0,
        p_payload: body,
      });
      if (error) throw new Error(error.message);
      await reload();
      if (editing) {
        Alert.alert('Changes saved ✅', `${payload.company} • ${payload.title} was updated for all Job Seekers.`, [
          { text: 'OK', onPress: () => router.back() },
        ]);
        return;
      }
      Alert.alert('Posted LIVE ✅', `${payload.company} • ${payload.title} is now visible to all Job Seekers.`, [
        { text: 'OK', onPress: () => router.replace('/admin/manage') },
      ]);
      setForm(EMPTY);
    } catch (e) {
      Alert.alert('Could not post', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <AdminHeader title={editing ? 'Edit Vacancy' : 'Post Vacancy'} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {loadingJob ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.intro}>Loading the saved vacancy…</Text>
            </View>
          ) : (
            <Text style={styles.intro}>
              {editing
                ? 'Edit any field and save — the live posting updates for every Job Seeker immediately. Fields you do not touch are kept exactly as they were.'
                : 'Same form as the Job Seeker upload — the only difference: your vacancy goes LIVE for every Job Seeker the moment you post (no approval queue).'}
            </Text>
          )}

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

          <TouchableOpacity disabled={busy} onPress={submit} style={[styles.cta, busy && { opacity: 0.6 }]}>
            <Text style={styles.ctaText}>{busy ? (editing ? 'Saving…' : 'Posting…') : editing ? 'Save Changes' : 'Post Vacancy LIVE'}</Text>
          </TouchableOpacity>
          <Text style={styles.note}>
            Admin posts skip the approval queue — verified &amp; hot on the Jobs page instantly.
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

/** Press-to-open dropdown — same component behaviour as the seeker form. */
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
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 10 },
  loadingBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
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
  cta: { backgroundColor: '#0A4D8C', borderRadius: 999, paddingVertical: 15, alignItems: 'center', marginTop: 8 },
  ctaText: { color: '#fff', fontSize: 15.5, fontWeight: '900' },
  note: { fontSize: 11.5, color: '#94a3b8', textAlign: 'center', lineHeight: 16, fontWeight: '600' },
});
