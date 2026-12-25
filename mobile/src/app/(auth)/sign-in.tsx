import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const brandLogo = require('@/assets/images/icon.png');
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from '@/context/auth';
import { colors, PRIVACY_POLICY_URL, radius } from '@/lib/theme';
import { openExternal } from '@/lib/open';
import { supabase } from '@/lib/supabase';

type Mode = 'in' | 'up';

export default function SignInScreen() {
  const router = useRouter();
  const { role } = useLocalSearchParams<{ role?: string }>();
  const { session, loading, signIn, signUp } = useAuth();
  const entryRole = role === 'recruiter' ? 'Recruiter' : 'Job Seeker';
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && session) return <Redirect href="/" />;

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/welcome');
  };

  const openPrivacy = () => {
    openExternal(PRIVACY_POLICY_URL, 'Could not open the Privacy Policy right now.');
  };

  const submit = async () => {
    setError(null);
    if (!email.trim() || !password) {
      const message = 'Enter your email and password to continue.';
      setError(message);
      Alert.alert(mode === 'in' ? 'Sign In' : 'Create Account', message);
      return;
    }
    if (mode === 'up' && password.length < 6) {
      const message = 'Password must be at least 6 characters.';
      setError(message);
      Alert.alert('Create Account', message);
      return;
    }
    if (mode === 'up') {
      const cleanName = name.trim().replace(/\s+/g, ' ');
      const digits = mobile.replace(/[^0-9]/g, '').slice(-10);
      if (cleanName.length < 3) {
        const message = 'Enter your full name (at least 3 characters).';
        setError(message);
        Alert.alert('Create Account', message);
        return;
      }
      if (digits.length !== 10) {
        const message = 'Enter a correct 10-digit Indian mobile number.';
        setError(message);
        Alert.alert('Create Account', message);
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'in') {
        await signIn(email, password);
        // Link any registration details captured before email confirmation.
        try {
          const raw = await AsyncStorage.getItem('pjs_pending_profile');
          if (raw) {
            const pending = JSON.parse(raw) as {
              role: string;
              name: string;
              mobile: string;
              email: string;
            };
            if (pending.email.toLowerCase() === email.trim().toLowerCase()) {
              await supabase.rpc('upsert_auth_profile', {
                p_role: pending.role,
                p_name: pending.name,
                p_mobile: pending.mobile,
                p_email: pending.email,
              });
              await AsyncStorage.removeItem('pjs_pending_profile');
            }
          }
        } catch {
          // Best effort — Profile completion can retry later.
        }
      } else {
        const result = await signUp(email, password);
        const profile = {
          role: entryRole.toLowerCase(),
          name: name.trim().replace(/\s+/g, ' '),
          mobile: mobile.replace(/[^0-9]/g, '').slice(-10),
          email: email.trim().toLowerCase(),
        };
        if (result === 'pending') {
          await AsyncStorage.setItem('pjs_pending_profile', JSON.stringify(profile));
          Alert.alert(
            'Confirm your email',
            'We sent a confirmation link to your email. Confirm it, then sign in.',
          );
          setMode('in');
        } else {
          try {
            await supabase.rpc('upsert_auth_profile', {
              p_role: profile.role,
              p_name: profile.name,
              p_mobile: profile.mobile,
              p_email: profile.email,
            });
          } catch {
            // Best effort — account exists; profile link retries on next sign-in.
          }
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Something went wrong.';
      setError(message);
      Alert.alert(mode === 'in' ? 'Sign In failed' : 'Sign Up failed', message);
    } finally {
      setBusy(false);
    }
  };

  const forgotPassword = async () => {
    if (!email.trim()) {
      Alert.alert('Forgot password', 'Enter your email first, then tap Forgot password.');
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim());
    if (resetError) {
      Alert.alert('Forgot password', resetError.message);
    } else {
      Alert.alert('Reset link sent', 'Check your email for the password reset link.');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity style={styles.backPill} onPress={goBack} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.backPillText}>‹</Text>
          </TouchableOpacity>
          <View style={styles.brandPanel}>
            <View style={styles.logoBox}>
              <Image source={brandLogo} style={styles.logoImg} />
            </View>
            <Text style={styles.brand}>Pharma Jobs Sales</Text>
            <Text style={styles.tagline}>The MR to NSM Jobs Network</Text>
          </View>

          <Text style={styles.pageHeading}>{entryRole} Login / Register</Text>

          <View style={styles.card}>
            <View style={styles.segment}>
              <TouchableOpacity
                style={[styles.segmentBtn, mode === 'in' && styles.segmentActive]}
                onPress={() => switchMode('in')}
                activeOpacity={0.85}
              >
                <Text style={[styles.segmentText, mode === 'in' && styles.segmentTextActive]}>
                  Sign In
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.segmentBtn, mode === 'up' && styles.segmentActive]}
                onPress={() => switchMode('up')}
                activeOpacity={0.85}
              >
                <Text style={[styles.segmentText, mode === 'up' && styles.segmentTextActive]}>
                  Create Account
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'up' ? (
              <>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="Your real name"
                  placeholderTextColor="#94A3B8"
                  autoCorrect={false}
                  editable={!busy}
                />
                <Text style={styles.label}>Mobile (10-digit)</Text>
                <TextInput
                  style={styles.input}
                  value={mobile}
                  onChangeText={setMobile}
                  placeholder="9876543210"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  maxLength={12}
                  editable={!busy}
                />
              </>
            ) : null}

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              editable={!busy}
            />

            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your password"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              autoCapitalize="none"
              textContentType={mode === 'in' ? 'password' : 'newPassword'}
              editable={!busy}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.submit, busy && styles.submitBusy]}
              onPress={submit}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.submitText}>
                  {mode === 'in' ? 'Sign In' : 'Create Account'}
                </Text>
              )}
            </TouchableOpacity>

            {mode === 'in' ? (
              <TouchableOpacity onPress={forgotPassword} style={styles.forgot} hitSlop={{ top: 8, bottom: 8 }}>
                <Text style={styles.forgotText}>Forgot password?</Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.hint}>
                A confirmation email will be sent — confirm it, then sign in.
              </Text>
            )}

            <Text style={styles.legal}>
              By continuing you agree to our{' '}
              <Text style={styles.legalLink} onPress={openPrivacy}>
                Privacy Policy
              </Text>
              .
            </Text>
          </View>

          <Text style={styles.footer}>Pharma Jobs Sales • Since 2026</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  backPill: {
    alignSelf: 'flex-start',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  backPillText: { fontSize: 30, fontWeight: '700', color: colors.white, marginTop: -5 },
  pageHeading: {
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '900',
    color: colors.white,
    marginBottom: 12,
  },
  brandPanel: { alignItems: 'center', paddingVertical: 28 },
  logoBox: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoImg: { width: 72, height: 72, borderRadius: 20 },
  brand: { fontSize: 26, fontWeight: '900', color: colors.white, letterSpacing: 0.2 },
  tagline: { marginTop: 5, fontSize: 13, fontWeight: '700', color: '#BBD9F2' },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    padding: 20,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#EEF2F7',
    borderRadius: radius.lg,
    padding: 4,
    marginBottom: 18,
  },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: radius.md, alignItems: 'center' },
  segmentActive: { backgroundColor: colors.white },
  segmentText: { fontSize: 14, fontWeight: '800', color: colors.textMuted },
  segmentTextActive: { color: colors.primary },
  label: { fontSize: 12.5, fontWeight: '800', color: colors.text, marginBottom: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12.5,
    fontSize: 15,
    color: colors.text,
    marginBottom: 14,
  },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  errorText: { color: '#B91C1C', fontSize: 13, fontWeight: '700', lineHeight: 18 },
  submit: {
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    paddingVertical: 15,
    alignItems: 'center',
  },
  submitBusy: { opacity: 0.8 },
  submitText: { color: colors.white, fontSize: 15.5, fontWeight: '900' },
  forgot: { alignSelf: 'center', marginTop: 14, padding: 4 },
  forgotText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  hint: {
    marginTop: 12,
    fontSize: 12.5,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  legal: {
    marginTop: 16,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 17,
  },
  legalLink: { color: colors.primary, fontWeight: '800' },
  footer: {
    marginTop: 22,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: '#BBD9F2',
  },
});
