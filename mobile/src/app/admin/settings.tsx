import { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AdminHeader } from '@/components/AdminHeader';
import { useAuth } from '@/context/auth';
import { supabase } from '@/lib/supabase';
import { fetchCommerceSettings, formatINR } from '@/lib/commerce';
import { colors } from '@/lib/theme';
import { BannerAd } from '@/components/BannerAd';
import { adCodeLabel, adsModuleAvailable, explainAdError, getLastBannerAttempt } from '@/lib/ads';
import { adUnitLabel, getAdUnitSource, useAdUnit } from '@/lib/adUnits';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function AdminSettingsScreen() {
  const { session } = useAuth();
  // The banner id the app would request RIGHT NOW (database override, else compiled).
  const bannerUnit = useAdUnit('banner');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [plansLine, setPlansLine] = useState('');
  // AdMob self-test: mounting <BannerAd force> issues one real request on this device.
  const [adTest, setAdTest] = useState(false);
  const [adReadout, setAdReadout] = useState<{ label: string; detail: string; good: boolean } | null>(null);

  useEffect(() => {
    void fetchCommerceSettings().then((s) => {
      setPlansLine(
        `${s.plans.starter.name} ${formatINR(s.plans.starter.price)}/${s.plans.starter.validityDays} days • ${s.plans.pro.name} ${formatINR(s.plans.pro.price)}/${s.plans.pro.validityDays} days. Receiver: ${s.payment.receiverName}.`,
      );
    });
  }, []);

  const changePassword = async () => {
    if (!current) return Alert.alert('Current password is wrong', 'Enter your current Admin password first.');
    if (next.length < 6)
      return Alert.alert('New password too short', 'New password must be at least 6 characters.');
    if (next !== confirm)
      return Alert.alert('Passwords do not match', 'New password and confirm password do not match.');
    if (!session?.user.email) return Alert.alert('Session expired', 'Please login to Admin again.');

    setBusy(true);
    try {
      // Verify the current password against Supabase Auth first (same as website).
      const verify = await supabase.auth.signInWithPassword({
        email: session.user.email,
        password: current,
      });
      if (verify.error || !verify.data.user) {
        Alert.alert('Current password is wrong');
        return;
      }
      const linked = await supabase.rpc('link_current_admin_auth_user');
      if (linked.error || linked.data !== true) {
        Alert.alert('Not authorized', 'This Supabase Auth user is not authorized as Admin.');
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) throw new Error(error.message);
      setCurrent('');
      setNext('');
      setConfirm('');
      Alert.alert('Admin password changed successfully 🔐', 'Use it from next login.');
    } catch (e) {
      Alert.alert(
        'Unable to change password',
        e instanceof Error ? e.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const runAdTest = () => {
    setAdTest(false);
    setAdReadout(null);
    // Re-mount on the next tick so a previous 'dead' verdict cannot be inherited.
    setTimeout(() => setAdTest(true), 60);
    setTimeout(() => {
      const last = getLastBannerAttempt();
      if (!last) {
        setAdReadout({
          label: 'No request recorded',
          detail:
            Platform.OS !== 'android'
              ? 'This screen is the web preview — AdMob only runs in the Android build.'
              : 'The banner did not report back yet. Open a Job Seeker or Recruiter screen that shows a banner, or check the device internet.',
          good: false,
        });
        return;
      }
      setAdReadout(
        last.ok
          ? { label: 'SERVING ✓', detail: 'AdMob returned a live ad for this unit on this device.', good: true }
          : {
              label: `Blocked — ${adCodeLabel(last.code)}`,
              detail: explainAdError(last.code, last.message),
              good: false,
            },
      );
    }, 6000);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <AdminHeader title="Settings" />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>📢 Ads (AdMob) — is serving working?</Text>
          <Text style={styles.cardIntro}>
            Job Seekers on an active Starter or Pro plan are shown no ads — that is what they paid for, and
            the store listing says so. Admin accounts are also ad-free by design. This card exists so
            "the banner is not showing" can be answered with a fact instead of a guess.
          </Text>
          <InfoRow label="Build" value={Platform.OS === 'android' ? 'Android ✓' : 'Web preview (no native ads)'} />
          <InfoRow
            label="Native ads module"
            value={adsModuleAvailable() ? 'Loaded ✓' : 'Not available in this build ✗'}
            good={adsModuleAvailable()}
          />
          <InfoRow label="Banner unit (live)" value={adUnitLabel(bannerUnit)} />
          <InfoRow
            label="Where that id comes from"
            value={
              getAdUnitSource('banner') === 'database'
                ? 'Admin → Payment Settings → AdMob ✓'
                : getAdUnitSource('banner') === 'cache'
                  ? 'saved on this device (offline copy) ✓'
                  : 'compiled default — set it in Payment Settings'
            }
            good={getAdUnitSource('banner') !== 'compiled'}
          />
          <Text style={styles.cardIntro}>
            In AdMob, set <Text style={styles.bold}>“Ad unit serving type” to Standard</Text> and read the ids
            from that list. Only Standard units may be requested by the app — pharma-banner-anchor and
            pharma-interstitial-apply were listed under <Text style={styles.bold}>Partner bidding</Text>, which
            is an ad-exchange serving type, and that is exactly what produced{' '}
            <Text style={styles.bold}>error-code-invalid-request</Text>. Paste the Standard ids into{' '}
            Payment Settings → AdMob and they apply on the next screen, with no new build.
          </Text>
          <TouchableOpacity onPress={runAdTest} style={styles.saveBtn}>
            <Text style={styles.saveText}>Run banner self-test on this device</Text>
          </TouchableOpacity>
          {adTest ? <BannerAd force variant="inline" gap={6} testID="banner-admin-selftest" /> : null}
          {adReadout ? (
            <View style={adReadout.good ? styles.noteGreen : styles.noteBlue}>
              <Text style={styles.noteBlueText}>
                <Text style={styles.bold}>{adReadout.label}:</Text> {adReadout.detail}
              </Text>
            </View>
          ) : (
            <Text style={styles.cardIntro}>
              Do not tap a test ad — clicking your own ads is an AdMob policy violation and can suspend the
              account.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>🔑 Change Admin Password</Text>
          <PwField label="Current Password" value={current} onChangeText={setCurrent} />
          <PwField label="New Password (min 6 characters)" value={next} onChangeText={setNext} />
          <PwField label="Confirm New Password" value={confirm} onChangeText={setConfirm} />
          <TouchableOpacity
            disabled={busy}
            onPress={() => void changePassword()}
            style={[styles.saveBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.saveText}>{busy ? 'Updating…' : 'Update Password'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>👤 My Account — Admin</Text>
          <Text style={styles.cardIntro}>
            Admin ID <Text style={styles.bold}>divakar</Text> is correct. Login also accepts{' '}
            <Text style={styles.bold}>admin</Text> or the registered Admin email.
          </Text>
          <InfoRow label="Name" value="M Divakar Reddy" />
          <InfoRow label="Admin ID" value="divakar ✓ Correct" />
          <InfoRow label="Registered Email" value={session?.user.email ?? '—'} />
          <InfoRow label="Password" value="••••••••" />
          <InfoRow label="Role" value="App Founder & Admin" />
          <InfoRow label="Status" value="Logged in • Unlimited access" good />
          <View style={styles.noteBlue}>
            <Text style={styles.noteBlueText}>
              <Text style={styles.bold}>All user accounts:</Text> open Users List to review any Job
              Seeker/Recruiter account, profile, plan and purchases. User passwords are never shown, and no
              universal/master password is enabled.
            </Text>
          </View>
          {plansLine ? (
            <View style={styles.noteGreen}>
              <Text style={styles.noteGreenText}>
                <Text style={styles.bold}>Current paid plans:</Text> {plansLine}
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.footer}>
          Keep your Admin password private and change it regularly. It is also required to securely save
          live payment receiving settings.
        </Text>
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function PwField({
  label,
  value,
  onChangeText,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.passwordWrap}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!show}
          placeholder="••••••••"
          placeholderTextColor="#94a3b8"
          style={styles.inputPassword}
        />
        <TouchableOpacity
          style={styles.eyeBtn}
          onPress={() => setShow((v) => !v)}
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={show ? 'Hide password' : 'Show password'}
        >
          <Text style={{ fontSize: 17 }}>{show ? '🙈' : '👁'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function InfoRow({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, good && { color: '#059669' }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 14 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 16, padding: 14, gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  cardIntro: { fontSize: 12, color: '#64748b', lineHeight: 17, fontWeight: '600' },
  bold: { fontWeight: '900', color: '#0f172a' },
  field: { gap: 5 },
  fieldLabel: { fontSize: 11.5, fontWeight: '800', color: '#334155' },
  input: {
    backgroundColor: '#fff',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14.5,
    color: '#0f172a',
  },
  passwordWrap: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    overflow: 'hidden',
  },
  inputPassword: { flex: 1, height: 46, paddingHorizontal: 12, paddingVertical: 0, fontSize: 14, color: '#0f172a' },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  saveBtn: { backgroundColor: '#0f172a', borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  saveText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  infoLabel: { fontSize: 12.5, color: '#64748b', fontWeight: '700' },
  infoValue: { fontSize: 13, color: '#0f172a', fontWeight: '900', flexShrink: 1, textAlign: 'right' },
  noteBlue: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#dbeafe', borderRadius: 10, padding: 10 },
  noteBlueText: { fontSize: 12, color: '#1e3a5f', lineHeight: 17 },
  noteGreen: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#d1fae5', borderRadius: 10, padding: 10 },
  noteGreenText: { fontSize: 12, color: '#065f46', lineHeight: 17 },
  footer: { fontSize: 11.5, color: '#94a3b8', fontWeight: '600', lineHeight: 16, textAlign: 'center' },
});
