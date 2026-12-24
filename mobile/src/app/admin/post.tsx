import { useState } from 'react';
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
import { router } from 'expo-router';
import { AdminHeader } from '@/components/AdminHeader';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';

const FIELD_TYPES = ['Trainee MR', 'Field MR', 'Senior MR', 'ASM', 'RSM', 'ZSM', 'NSM'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Form = {
  company: string;
  title: string;
  division: string;
  state: string;
  city: string;
  area: string;
  type: string;
  exp: string;
  ctc: string;
  vacancies: string;
  qual: string;
  desc: string;
  contactPerson: string;
  phone: string;
  email: string;
  urgent: boolean;
};

const EMPTY: Form = {
  company: '',
  title: '',
  division: '',
  state: 'Telangana',
  city: '',
  area: '',
  type: 'Field MR',
  exp: '0-2 yrs',
  ctc: '',
  vacancies: '1',
  qual: 'B.Pharm / M.Pharm / B.Sc',
  desc: '',
  contactPerson: '',
  phone: '',
  email: '',
  urgent: false,
};

export default function PostVacancyScreen() {
  const { reload } = useJobs();
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    // Same required-field + email-format validation as the website.
    if (!form.company.trim()) return Alert.alert('Company name required', 'Please enter the hiring company.');
    if (!form.ctc.trim()) return Alert.alert('CTC required', 'Please enter the CTC / package.');
    if (!form.phone.trim()) return Alert.alert('Phone required', 'Please enter a contact phone number.');
    if (!form.email.trim()) return Alert.alert('Email required', 'Please enter a contact email.');
    if (!EMAIL_RE.test(form.email.trim()))
      return Alert.alert('Invalid email', 'Please enter a valid email address (e.g. hr@company.com).');

    Alert.alert(
      'Post this vacancy LIVE?',
      `${form.company} • ${form.title || 'Vacancy'} will be published to all Job Seekers immediately.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Post LIVE',
          style: 'default',
          onPress: () => void doPost(),
        },
      ],
    );
  };

  const doPost = async () => {
    setBusy(true);
    try {
      const city = form.city.trim() || form.state.trim();
      const payload = {
        id: `admin-${Date.now()}`,
        title: form.title.trim() || 'Vacancy',
        company: form.company.trim(),
        division: form.division.trim(),
        location: city,
        hq: form.state.trim(),
        area: form.area.trim(),
        type: form.type,
        exp: form.exp.trim(),
        ctc: form.ctc.trim(),
        vacancies: Number(form.vacancies) || 1,
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        qual: form.qual.trim(),
        desc:
          form.desc.trim() ||
          `Urgent opening at ${form.company.trim()} in ${city}. ${form.qual.trim()} Apply now.`,
        posted: 'Just now',
        verified: true,
        urgent: form.urgent,
        hot: form.urgent,
        skills: ['Field Work', 'Target Achievement', 'Relationship Building'],
        perks: ['Fuel Allowance', 'Mobile Allowance', 'Monthly Incentives'],
        color: '#0284c7',
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'jobs',
        p_record_id: payload.id,
        p_position: 0,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      await reload();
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

  const Field = ({
    label,
    keyName,
    placeholder,
    required,
    keyboardType,
    multiline,
  }: {
    label: string;
    keyName: keyof Form;
    placeholder?: string;
    required?: boolean;
    keyboardType?: 'default' | 'phone-pad' | 'email-address' | 'numeric';
    multiline?: boolean;
  }) => (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.req}> *</Text> : null}
      </Text>
      <TextInput
        value={String(form[keyName])}
        onChangeText={(t) => set(keyName, t as never)}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        keyboardType={keyboardType}
        multiline={multiline}
        style={[styles.input, multiline && styles.inputMultiline]}
        autoCapitalize={keyName === 'email' ? 'none' : 'words'}
      />
    </View>
  );

  return (
    <View style={styles.screen}>
      <AdminHeader title="Post Vacancy" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro}>
            Same flow as the website — the vacancy goes LIVE for every Job Seeker the moment you post.
          </Text>

          <Field label="Company" keyName="company" placeholder="Hiring company name" required />
          <Field label="Job Title" keyName="title" placeholder="e.g. Field Medical Representative" />
          <Field label="Division / Product" keyName="division" placeholder="e.g. Derma, Cardiology" />

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="State" keyName="state" placeholder="State" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="City" keyName="city" placeholder="City / HQ" />
            </View>
          </View>
          <Field label="Area / Territory" keyName="area" placeholder="e.g. Hyderabad West" />

          <Text style={styles.label}>Role Type</Text>
          <View style={styles.chips}>
            {FIELD_TYPES.map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => set('type', t)}
                style={[styles.chip, form.type === t && styles.chipOn]}
              >
                <Text style={[styles.chipText, form.type === t && styles.chipTextOn]}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="Experience" keyName="exp" placeholder="0-2 yrs" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="CTC" keyName="ctc" placeholder="₹25,000 – ₹40,000" required />
            </View>
          </View>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="Vacancies" keyName="vacancies" keyboardType="numeric" placeholder="1" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Qualification" keyName="qual" placeholder="B.Pharm / M.Pharm" />
            </View>
          </View>

          <Field label="Description" keyName="desc" placeholder="Leave blank to auto-generate" multiline />
          <Field label="Contact Person" keyName="contactPerson" placeholder="HR / Manager name" />
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field label="Phone" keyName="phone" keyboardType="phone-pad" placeholder="10-digit mobile" required />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Email" keyName="email" keyboardType="email-address" placeholder="hr@company.com" required />
            </View>
          </View>

          <View style={styles.urgentRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Mark as URGENT</Text>
              <Text style={styles.hint}>Shows the amber urgent badge on the card.</Text>
            </View>
            <Switch
              value={form.urgent}
              onValueChange={(v) => set('urgent', v)}
              trackColor={{ true: '#f59e0b', false: '#cbd5e1' }}
            />
          </View>

          <TouchableOpacity
            disabled={busy}
            onPress={submit}
            style={[styles.cta, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.ctaText}>{busy ? 'Posting…' : 'Post Vacancy LIVE'}</Text>
          </TouchableOpacity>
          <View style={{ height: 48 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 12 },
  intro: { color: '#475569', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  field: { gap: 5 },
  label: { fontSize: 12, fontWeight: '800', color: '#334155' },
  req: { color: '#dc2626' },
  hint: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  input: {
    backgroundColor: '#fff',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    color: '#0f172a',
  },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top' },
  row2: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipOn: { backgroundColor: '#0A4D8C', borderColor: '#0A4D8C' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: '#fff' },
  urgentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 4,
  },
  cta: {
    backgroundColor: '#0A4D8C',
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 6,
  },
  ctaText: { color: '#fff', fontSize: 15.5, fontWeight: '900' },
});
