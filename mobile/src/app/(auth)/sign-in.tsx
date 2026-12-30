import { Redirect, router, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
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

const brandLogo = require('@/assets/images/icon.png');
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getRoleProbeReport, useAuth } from '@/context/auth';
import { colors, radius } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';

type Mode = 'in' | 'up';

/**
 * Names the identity the app is actually holding. Until this line existed, every report of
 * "login says no member profile" was undiagnosable from a screenshot: the message looked
 * identical whether the member had no profile row, the phone was offline, or — the real cause
 * in 1.2.8 — a session restored from a build pointed at a different Supabase backend was being
 * sent with every request. One line turns that into a five-second diagnosis.
 */
/**
 * One line naming WHY the last role check failed (e.g. "server: PGRST202 …" vs "network:
 * fetch failed" vs "server said: unauthenticated"). The 1027→1030 hunt went blind three
 * times because the waiting screen could only say "still checking"; a screenshot of this
 * line is now a diagnosis. Kept off the settled dead-end screen, which has a real answer.
 */
function ProbeNote() {
  const note = getRoleProbeReport();
  if (!note) return null;
  return (
    <Text style={[styles.roleWaitText, { color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 8, textAlign: 'center' }]}>
      Last check: {note}
    </Text>
  );
}

function SignInAccountLine() {
  const { session } = useAuth();
  const account = session?.user?.email || session?.user?.phone || 'unknown account';
  const uid = session?.user?.id ?? '';
  return (
    <Text style={[styles.roleWaitText, { color: 'rgba(255,255,255,0.72)', fontSize: 12, marginTop: 10, textAlign: 'center' }]}>
      Signed in as {account}
      {uid ? `\n(id ${uid.slice(0, 8)}…)` : ''}
    </Text>
  );
}

export default function SignInScreen() {
  const router = useRouter();
  const { role } = useLocalSearchParams<{ role?: string }>();
  const {
    session,
    loading,
    role: memberRole,
    roleSettled,
    roleError,
    roleUid,
    refreshRole,
    signIn,
    signUp,
    signOut,
  } = useAuth();
  const entryRole = role === 'recruiter' ? 'Recruiter' : 'Job Seeker';
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Checking your account…" used to be the only gate screen with no way out: if the role
  // probe never settled, a member just stared at a spinner. After 12 s the recovery buttons
  // appear, so no state in the provider can strand anyone again.
  const [gateStuck, setGateStuck] = useState(false);

  // STRICT ROLE ROUTING — the role always comes from the database
  // (AuthProvider re-fetches it on every session change, including app
  // launch/session restore). A member whose DB role does not match this
  // page is blocked with a clear alert, never routed into the wrong
  // dashboard.
  // A settled answer only counts if it was computed for THIS uid. Without this, a gate
  // left over from a previous session (or from a null-session event that used to settle it)
  // could paint the dead-end screen onto a perfectly valid member.
  const staleGate = roleSettled && !roleUid && Boolean(session?.user.id);

  useEffect(() => {
    const waiting = Boolean(session) && !memberRole && (!roleSettled || staleGate);
    if (!waiting) {
      setGateStuck(false);
      return;
    }
    const t = setTimeout(() => setGateStuck(true), 12000);
    return () => clearTimeout(t);
  }, [session, memberRole, roleSettled, staleGate]);

  if (!loading && session) {
    if ((!memberRole && !roleSettled) || staleGate) {
      // Role still being fetched from Supabase — never guess.
      return (
        <SafeAreaView style={[styles.safe, { backgroundColor: colors.primaryDark }]} edges={['top', 'bottom']}>
          <View style={styles.roleWait}>
            <ActivityIndicator color="#fff" size="large" />
            <Text style={[styles.roleWaitText, { color: '#fff' }]}>Checking your account…</Text>
            {gateStuck ? (
              <>
                <Text style={[styles.roleWaitText, { color: 'rgba(255,255,255,0.78)', fontSize: 13, marginTop: 12, textAlign: 'center' }]}>
                  Still checking — your connection or the server may be slow. Your login is safe.
                </Text>
                <SignInAccountLine />
                <ProbeNote />
                <RoleRecoveryButtons onSignOut={() => void signOut()} onRetry={() => void refreshRole()} />
              </>
            ) : null}
          </View>
        </SafeAreaView>
      );
    }
    if (roleError && !memberRole) {
      // Server unreachable and nothing cached: retry rather than dead-end.
      return (
        <SafeAreaView style={[styles.safe, { backgroundColor: colors.primaryDark }]} edges={['top', 'bottom']}>
          <View style={styles.roleWait}>
            <Text style={styles.roleWaitIcon}>📶</Text>
            <Text style={[styles.roleWaitText, { color: '#fff', textAlign: 'center' }]}>
              Could not confirm your account role — your connection dropped. Your login is safe, just
              retry.
            </Text>
            <SignInAccountLine />
            <ProbeNote />
            <RoleRecoveryButtons onSignOut={() => void signOut()} onRetry={() => void refreshRole()} />
          </View>
        </SafeAreaView>
      );
    }
    if (!memberRole && roleSettled) {
      // No auth-linked profile row (e.g. confirmed by email but never linked).
      // Show a clear recovery screen instead of hanging forever.
      return (
        <SafeAreaView style={[styles.safe, { backgroundColor: colors.primaryDark }]} edges={['top', 'bottom']}>
          <View style={styles.roleWait}>
            <Text style={styles.roleWaitIcon}>⚠️</Text>
            <Text style={[styles.roleWaitText, { color: '#fff', textAlign: 'center' }]}>
              No member record is attached to this sign-in yet. Retry once — the app re-checks the
              account before showing this. If you registered on the website with your mobile number,
              sign out and sign in again with the same number or email.
            </Text>
            <SignInAccountLine />
            <RoleRecoveryButtons onSignOut={() => void signOut()} onRetry={() => void refreshRole()} />
          </View>
        </SafeAreaView>
      );
    }
    // Role always wins over the page the member typed their password into:
    // every case is an instant <Redirect>, so the correct home screen is the
    // FIRST screen rendered — no interim dashboard, no "wrong page" dead end.
    if (memberRole === 'admin') return <Redirect href="/admin" />;
    if (entryRole === 'Recruiter') {
      if (memberRole === 'recruiter') return <Redirect href="/recruiters" />;
      // Job Seeker used the Recruiter login page → seeker home.
      return <Redirect href="/" />;
    }
    if (memberRole === 'seeker') return <Redirect href="/" />;
    // Recruiter used the Job Seeker login page → recruiter dashboard.
    return <Redirect href="/recruiters" />;
  }

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/welcome');
  };

  // In-app Privacy Policy (Legal & Support screen) — the external
  // privacy-policy.html URL does not exist on the website.
  const openPrivacy = () => {
    router.push('/legal');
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
        // Role comes from the database, never the page — the render-level
        // guard above routes (or blocks) as soon as it lands.
        void refreshRole();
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
              const legacyRole = pending.role.toLowerCase().replace(/\s+/g, '');
              await supabase.rpc('upsert_auth_profile', {
                p_role: legacyRole === 'jobseeker' ? 'seeker' : legacyRole,
                p_name: pending.name,
                p_mobile: pending.mobile,
                p_email: pending.email,
              });
              await AsyncStorage.removeItem('pjs_pending_profile');
            }
          }
          void refreshRole();
        } catch {
          // Best effort — Profile completion can retry later.
        }
      } else {
        const profile = {
          // The database knows exactly two roles: 'seeker' and 'recruiter'.
          // Sending the display label ('Job Seeker') was rejected by the server.
          role: entryRole === 'Recruiter' ? 'recruiter' : 'seeker',
          name: name.trim().replace(/\s+/g, ' '),
          mobile: mobile.replace(/[^0-9]/g, '').slice(-10),
          email: email.trim().toLowerCase(),
        };

        // Pre-flight availability check: warn BEFORE an Auth account exists,
        // so no half-created (unsignable) account is left behind.
        let blocked = '';
        try {
          const { data: avail } = await supabase.rpc('check_registration_availability', {
            p_mobile: profile.mobile,
            p_email: profile.email,
            p_role: profile.role,
          });
          const verdict = (avail ?? {}) as { ok?: boolean; message?: string };
          if (verdict.ok === false) blocked = verdict.message ?? 'These details are already registered.';
        } catch {
          // Check unavailable — continue with normal signup.
        }
        if (blocked) {
          setError(blocked);
          Alert.alert('Cannot create account', blocked);
          if (blocked.toLowerCase().includes('sign in instead')) setMode('in');
          return;
        }

        const result = await signUp(email, password);
        if (result === 'pending') {
          await AsyncStorage.setItem('pjs_pending_profile', JSON.stringify(profile));
          Alert.alert(
            'Confirm your email',
            'We sent a confirmation link to your email. Confirm it, then sign in.',
          );
          setMode('in');
          return;
        }

        // Logged in now — link the Auth user to the app profile. Never swallow
        // the failure: keep the details so the next sign-in retries.
        const link = await supabase.rpc('upsert_auth_profile', {
          p_role: profile.role,
          p_name: profile.name,
          p_mobile: profile.mobile,
          p_email: profile.email,
        });
        if (link.error) {
          await AsyncStorage.setItem('pjs_pending_profile', JSON.stringify(profile));
          const message = `Login created, but the profile was not saved: ${link.error.message}`;
          setError(message);
          Alert.alert(
            'One step left',
            `${message}\n\nYour details are saved on this phone — sign in again to retry.`,
          );
        } else {
          await AsyncStorage.removeItem('pjs_pending_profile');
          void refreshRole();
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
            <View style={styles.passwordWrap}>
              <TextInput
                style={styles.inputPassword}
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                textContentType={mode === 'in' ? 'password' : 'newPassword'}
                editable={!busy}
              />
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setShowPassword((v) => !v)}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              >
                <Text style={styles.eyeIcon}>{showPassword ? '🙈' : '👁'}</Text>
              </TouchableOpacity>
            </View>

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
  passwordWrap: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    marginBottom: 14,
    overflow: 'hidden',
  },
  inputPassword: {
    flex: 1,
    height: 50,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 15,
    color: colors.text,
  },
  eyeBtn: { paddingHorizontal: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  eyeIcon: { fontSize: 18 },
  roleWait: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  roleWaitText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  roleWaitIcon: { fontSize: 40 },
  recoveryBtn: { backgroundColor: '#fff', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 26 },
  recoveryBtnText: { color: colors.primaryDark, fontWeight: '900', fontSize: 14 },
  recoveryGhost: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)', borderRadius: 999, paddingVertical: 11, paddingHorizontal: 26 },
  recoveryGhostText: { color: '#fff', fontWeight: '800', fontSize: 13.5 },
  blockedBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 },
  blockedIcon: { fontSize: 44 },
  blockedText: { fontSize: 15, fontWeight: '800', color: colors.text, textAlign: 'center', lineHeight: 22 },
  blockedBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingVertical: 13, paddingHorizontal: 22 },
  blockedBtnText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  blockedGhost: { paddingVertical: 8 },
  blockedGhostText: { color: colors.primary, fontWeight: '800', fontSize: 13.5 },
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


function RoleRecoveryButtons({ onSignOut, onRetry }: { onSignOut: () => void; onRetry: () => void }) {
  return (
    <>
      <TouchableOpacity style={styles.recoveryBtn} onPress={onRetry} activeOpacity={0.85}>
        <Text style={styles.recoveryBtnText}>↻ Retry</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.recoveryGhost} onPress={onSignOut} activeOpacity={0.85}>
        <Text style={styles.recoveryGhostText}>Sign out</Text>
      </TouchableOpacity>
    </>
  );
}
