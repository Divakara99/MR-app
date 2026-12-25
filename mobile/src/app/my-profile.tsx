import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/lib/theme';

const MOBILE_RE = /^[6-9]\d{9}$/;

export default function MyProfileScreen() {
  const { session } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [memberSince, setMemberSince] = useState('—');
  const [bio, setBio] = useState('');
  const [bioExp, setBioExp] = useState('');
  const [profileJson, setProfileJson] = useState<Record<string, unknown> | null>(null);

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
            const json = (p as { profile?: Record<string, unknown> }).profile;
            setProfileJson(json ?? null);
            setBio(typeof json?.bio === 'string' ? json.bio : '');
            setBioExp(typeof json?.bioExp === 'string' ? json.bioExp : '');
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
    const bioText = bio.trim();
    const bioExpText = bioExp.trim();
    if (role === 'seeker') {
      if (bioText.length > 0 && bioText.length < 15) {
        Alert.alert('Basic Bio', 'Write at least 15 characters — a short intro about you.');
        return;
      }
      if (bioText.length > 300) {
        Alert.alert('Basic Bio', 'Keep the bio under 300 characters.');
        return;
      }
      if (bioExpText.length > 300) {
        Alert.alert('Work Experience', 'Keep the work experience details under 300 characters.');
        return;
      }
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
      if (role === 'seeker') {
        const nextProfile = { ...(profileJson ?? {}), bio: bioText, bioExp: bioExpText };
        const { error: bioError } = await supabase.rpc('update_auth_seeker_profile', {
          p_profile: nextProfile,
        });
        if (bioError) throw new Error(bioError.message);
        setProfileJson(nextProfile);
        setBio(bioText);
        setBioExp(bioExpText);
      }
      setMobile(digits);
      Alert.alert(
        'Profile saved ✅',
        role === 'seeker' && !bioText
          ? 'Name and mobile updated. Add your Basic Bio — it is required to apply for jobs.'
          : 'Your profile details are updated.',
      );
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (name.trim()[0] || email[0] || 'P').toUpperCase();
  const roleLabel = role === 'recruiter' ? 'Recruiter' : role === 'seeker' ? 'Job Seeker' : '—';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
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

          <Text style={styles.label}>Full Name *</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Ramesh Reddy"
            placeholderTextColor="#94a3b8"
            style={styles.input}
            autoCapitalize="words"
            editable={!loading}
          />

          <Text style={styles.label}>Mobile Number *</Text>
          <TextInput
            value={mobile}
            onChangeText={setMobile}
            placeholder="10-digit mobile number"
            placeholderTextColor="#94a3b8"
            keyboardType="phone-pad"
            style={styles.input}
            editable={!loading}
          />

          <Text style={styles.label}>Email (login)</Text>
          <TextInput value={email} style={[styles.input, styles.inputLocked]} editable={false} />

          <Text style={styles.label}>Account Type</Text>
          <View style={styles.roleRow}>
            <Text style={styles.roleChip}>{roleLabel}</Text>
            <Text style={styles.roleHint}>Contact support to switch Job Seeker ↔ Recruiter</Text>
          </View>

          {role === 'seeker' ? (
            <>
              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Basic Bio *</Text>
                  <TextInput
                    value={bio}
                    onChangeText={setBio}
                    placeholder="Short intro — required to apply"
                    placeholderTextColor="#94a3b8"
                    multiline
                    style={[styles.input, styles.bioCol]}
                    editable={!loading}
                    maxLength={300}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Work Experience</Text>
                  <TextInput
                    value={bioExp}
                    onChangeText={setBioExp}
                    placeholder="Experienced? Companies & roles"
                    placeholderTextColor="#94a3b8"
                    multiline
                    style={[styles.input, styles.bioCol]}
                    editable={!loading}
                    maxLength={300}
                  />
                </View>
              </View>
              <Text style={styles.bioHint}>
                Column fields, not a paragraph — Bio is required to apply and travels with your mail /
                WhatsApp application. Freshers can leave Work Experience empty.
              </Text>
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
          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  input: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: '#0f172a',
  },
  inputLocked: { backgroundColor: '#f1f5f9', color: '#64748b' },
  row2: { flexDirection: 'row', gap: 10 },
  bioCol: { minHeight: 92, textAlignVertical: 'top', fontSize: 13.5, lineHeight: 19 },
  bioHint: { fontSize: 11.5, color: '#0369a1', fontWeight: '700', lineHeight: 16 },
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
});
