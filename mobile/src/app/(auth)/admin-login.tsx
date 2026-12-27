import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useAuth } from '@/context/auth';
import { colors, radius, WEBSITE_URL } from '@/lib/theme';
import { supabase } from '@/lib/supabase';

const founderPhoto = require('@/assets/images/founder.jpg');
const brandLogo = require('@/assets/images/icon.png');

/**
 * Admin login — same flow as the website: Admin ID / Email is resolved
 * through the existing get_admin_auth_email RPC, the password is the
 * Supabase Auth password, and link_current_admin_auth_user() must confirm
 * the allowlist row (app_admins) before the session is accepted.
 */
export default function AdminLoginScreen() {
  const router = useRouter();
  const { session, loading, role } = useAuth();

  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showForgot, setShowForgot] = useState(false);
  const [forgotId, setForgotId] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);

  // A live session here does NOT mean the member is an Admin — anyone who
  // deep-links to this page must be sent to their own dashboard, and the role
  // gate at / decides which one that is (it also routes Admins to /admin once
  // the role is confirmed).
  if (!loading && session) return <Redirect href={role === 'admin' ? '/admin' : '/'} />;

  const resolveAdminEmail = async (identifier: string): Promise<string | null> => {
    const { data, error: rpcError } = await supabase.rpc('get_admin_auth_email', {
      p_identifier: identifier,
    });
    if (rpcError) throw rpcError;
    const row = ((data ?? []) as Array<{ email?: string }>)[0];
    return row?.email ? row.email : null;
  };

  const login = async () => {
    if (busy) return;
    const enteredId = adminId.trim().toLowerCase();
    if (!enteredId || !password) {
      setError('Enter Admin ID/Email and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const adminEmail = await resolveAdminEmail(enteredId);
      if (!adminEmail) {
        setError('Wrong Admin ID/Email or Password. Please try again.');
        return;
      }

      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: adminEmail,
        password,
      });
      if (authError || !data.user) {
        const raw = (authError?.message ?? '').toLowerCase();
        setError(
          raw.includes('email not confirmed')
            ? 'Please confirm the Admin email first, then login.'
            : 'Wrong Admin ID/Email or Password. If the Admin Auth user is not created yet, create the registered Admin email once in Supabase Dashboard → Authentication → Users → Add user, then login here.',
        );
        return;
      }

      const { data: linked, error: linkError } = await supabase.rpc(
        'link_current_admin_auth_user',
      );
      if (linkError || linked !== true) {
        await supabase.auth.signOut().catch(() => undefined);
        setError('This Supabase Auth user is not authorized as Admin.');
        return;
      }

      // Session is live — jump straight into the guarded Admin dashboard.
      router.replace('/admin');
    } catch {
      setError(
        'Unable to login to Admin right now. Please check your internet connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const sendResetLink = async () => {
    if (forgotBusy) return;
    const id = forgotId.trim().toLowerCase();
    const email = forgotEmail.trim().toLowerCase();
    if (!id || !email) {
      setForgotError('Enter Admin ID and registered Admin email.');
      return;
    }
    setForgotBusy(true);
    setForgotError('');
    try {
      const adminEmail = await resolveAdminEmail(id);
      if (!adminEmail || adminEmail.trim().toLowerCase() !== email) {
        setForgotError('Admin ID and registered Admin email do not match.');
        return;
      }
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(adminEmail, {
        redirectTo: WEBSITE_URL,
      });
      if (resetError) throw resetError;
      setShowForgot(false);
      setForgotId('');
      setForgotEmail('');
      Alert.alert(
        'Reset email sent',
        'Admin password reset email requested ✅ If the Admin Auth user exists, open the email link to set a new password.',
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      setForgotError(
        message.toLowerCase().includes('rate') || message.toLowerCase().includes('too many')
          ? 'Too many attempts. Please wait a minute and try again.'
          : 'Unable to send Admin password reset email right now. Please try again.',
      );
    } finally {
      setForgotBusy(false);
    }
  };

  return (
    <View style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Back + brand card */}
        <View style={styles.topRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Go back"
          >
            <Text style={styles.backText}>‹</Text>
          </TouchableOpacity>
          <View style={styles.brandCard}>
            <Image source={brandLogo} style={styles.brandLogo} />
            <View style={{ flex: 1 }}>
              <Text style={styles.brandTitle} numberOfLines={1}>
                Pharma Jobs Sales
              </Text>
              <Text style={styles.brandSubtitle} numberOfLines={1}>
                The MR to NSM Jobs Network
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.headBlock}>
            <Image source={founderPhoto} style={styles.founderPhoto} />
            <View style={styles.adminBadge}>
              <Text style={styles.adminBadgeText}>👑 ADMIN ONLY</Text>
            </View>
            <Text style={styles.title}>Admin Login</Text>
            <Text style={styles.founderName}>M Divakar Reddy</Text>
            <Text style={styles.founderRole}>App Founder — Pharma Jobs Sales • Admin</Text>
          </View>

          <Text style={styles.label}>Admin ID / Email</Text>
          <TextInput
            style={styles.input}
            value={adminId}
            onChangeText={setAdminId}
            placeholder="Enter Mail id"
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            editable={!busy}
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}>
            <TextInput
              style={styles.passwordInput}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter admin password"
              placeholderTextColor="#94A3B8"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoComplete="off"
              editable={!busy}
            />
            <TouchableOpacity
              style={styles.showPass}
              onPress={() => setShowPassword((value) => !value)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.showPassText}>{showPassword ? 'Hide' : 'Show'}</Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.loginBtn, busy && { opacity: 0.65 }]}
            onPress={login}
            disabled={busy}
            activeOpacity={0.85}
          >
            {busy ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.loginBtnText}>Login to Dashboard</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.forgotToggle}
            onPress={() => {
              setShowForgot((value) => !value);
              setForgotError('');
            }}
          >
            <Text style={styles.forgotToggleText}>Forgot Admin Password?</Text>
          </TouchableOpacity>

          {showForgot ? (
            <View style={styles.forgotBox}>
              <Text style={styles.forgotHint}>
                <Text style={{ fontWeight: '900', color: colors.text }}>
                  Reset Admin password:
                </Text>{' '}
                enter the Admin ID and registered Admin email. We will email a secure reset link
                if the Admin Auth user exists.
              </Text>

              <Text style={styles.label}>Admin ID</Text>
              <TextInput
                style={styles.input}
                value={forgotId}
                onChangeText={setForgotId}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!forgotBusy}
              />

              <Text style={styles.label}>Registered Admin Email</Text>
              <TextInput
                style={styles.input}
                value={forgotEmail}
                onChangeText={setForgotEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!forgotBusy}
              />

              {forgotError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{forgotError}</Text>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.resetBtn, forgotBusy && { opacity: 0.65 }]}
                onPress={sendResetLink}
                disabled={forgotBusy}
                activeOpacity={0.85}
              >
                {forgotBusy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.loginBtnText}>Email Admin Reset Link</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: 16, paddingBottom: 36 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  backText: { fontSize: 30, fontWeight: '700', color: colors.text, marginTop: -5 },
  brandCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  brandLogo: { width: 40, height: 40, borderRadius: 10 },
  brandTitle: { fontSize: 15, fontWeight: '900', color: colors.text },
  brandSubtitle: { fontSize: 9, fontWeight: '800', color: colors.primary, letterSpacing: 0.3 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 22,
    shadowColor: '#0F172A',
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  headBlock: { alignItems: 'center', marginBottom: 18 },
  founderPhoto: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 4,
    borderColor: colors.primarySoft,
  },
  adminBadge: {
    marginTop: 12,
    backgroundColor: '#FBBF24',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  adminBadgeText: { fontSize: 11, fontWeight: '900', color: '#7C2D12', letterSpacing: 0.6 },
  title: { marginTop: 8, fontSize: 24, fontWeight: '900', color: colors.text },
  founderName: { marginTop: 4, fontSize: 14, fontWeight: '800', color: colors.primary },
  founderRole: { marginTop: 2, fontSize: 11.5, color: colors.textMuted, fontWeight: '600' },
  label: { fontSize: 12.5, fontWeight: '800', color: '#475569', marginBottom: 6 },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12.5,
    fontSize: 15,
    color: colors.text,
    marginBottom: 14,
  },
  passwordRow: { position: 'relative', marginBottom: 14 },
  passwordInput: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingRight: 62,
    paddingVertical: 12.5,
    fontSize: 15,
    color: colors.text,
  },
  showPass: { position: 'absolute', right: 12, top: 12 },
  showPassText: { fontSize: 13, fontWeight: '900', color: colors.primary },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  errorText: { color: '#B91C1C', fontSize: 12.5, fontWeight: '700', lineHeight: 18 },
  loginBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    paddingVertical: 15,
    alignItems: 'center',
  },
  loginBtnText: { color: colors.white, fontSize: 15, fontWeight: '900' },
  forgotToggle: { alignSelf: 'center', marginTop: 14, padding: 6 },
  forgotToggleText: { fontSize: 13, fontWeight: '900', color: colors.primary },
  forgotBox: {
    marginTop: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  forgotHint: { fontSize: 12, color: '#475569', lineHeight: 18, marginBottom: 12 },
  resetBtn: {
    backgroundColor: '#0F172A',
    borderRadius: radius.xl,
    paddingVertical: 13,
    alignItems: 'center',
  },
});
