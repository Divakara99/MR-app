import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const DELETION_REASON_OPTIONS = [
  'I got a job and no longer need this account',
  'I want to use another mobile number',
  'I want to register as a Recruiter with this mobile',
  'I created this account by mistake',
  'Privacy / personal reasons',
  'Other proper reason',
];

type DeletionRow = { id: string; mobile?: string; status?: string };

export default function DeleteAccountScreen() {
  const [category, setCategory] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [ownPending, setOwnPending] = useState<DeletionRow | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
      const seeker = Array.isArray(profiles)
        ? (profiles as { role: string; mobile: string }[]).find((p) => p.role === 'seeker')
        : null;
      if (!seeker?.mobile) {
        setOwnPending(null);
        return;
      }
      const { data } = await supabase.rpc('list_app_sync_records', {
        p_collection_key: 'deletion_requests',
      });
      if (!Array.isArray(data)) {
        setOwnPending(null);
        return;
      }
      const mine = (data as { record_id: string; payload: Record<string, unknown> }[]).find(
        (r) =>
          String((r.payload as { mobile?: string }).mobile ?? '') === seeker.mobile &&
          ((r.payload as { status?: string }).status ?? 'pending') === 'pending',
      );
      setOwnPending(mine ? { id: mine.record_id, mobile: seeker.mobile, status: 'pending' } : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = () => {
    if (!category) {
      Alert.alert('Reason needed', 'Please select a reason for deleting your Job Seeker account.');
      return;
    }
    const clean = details.trim().replace(/\s+/g, ' ');
    if (clean.length < 20) {
      Alert.alert(
        'More detail needed',
        'Please write a proper reason in at least 20 characters so Admin can understand and review it.',
      );
      return;
    }
    if (clean.length > 500) {
      Alert.alert('Too long', 'Please keep the reason within 500 characters.');
      return;
    }
    Alert.alert(
      'Submit deletion request?',
      'Admin M Divakar Reddy will review your reason. Your account stays active until the request is approved.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Submit Request', style: 'destructive', onPress: () => void doSubmit(clean) },
      ],
    );
  };

  const doSubmit = async (clean: string) => {
    setBusy(true);
    try {
      const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
      const seeker = Array.isArray(profiles)
        ? (profiles as { role: string; name: string; mobile: string; email: string; created_at?: string }[]).find(
            (p) => p.role === 'seeker',
          )
        : null;
      if (!seeker?.mobile) {
        Alert.alert('No Job Seeker account', 'No Job Seeker profile is linked to this login.');
        return;
      }
      const id = `delete-request-${Date.now()}`;
      const payload = {
        name: seeker.name,
        mobile: seeker.mobile,
        email: seeker.email,
        accountCreatedAt: seeker.created_at ?? '',
        reasonCategory: category,
        reasonDetails: clean,
        status: 'pending',
        requestedAt: new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
      };
      const { error } = await supabase.rpc('upsert_app_sync_record', {
        p_collection_key: 'deletion_requests',
        p_record_id: id,
        p_position: 0,
        p_payload: payload,
      });
      if (error) throw new Error(error.message);
      Alert.alert(
        'Request submitted ✅',
        'Account deletion request submitted. Admin Divakar Reddy will review your reason.',
        [{ text: 'OK', onPress: () => router.back() }],
      );
      setCategory('');
      setDetails('');
      void load();
    } catch (e) {
      Alert.alert('Could not submit', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = () => {
    Alert.alert(
      'Withdraw Deletion Request?',
      'Are you sure you want to withdraw your pending account-deletion request? Your Job Seeker account will remain active.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Withdraw Request', onPress: () => void doWithdraw() },
      ],
    );
  };

  const doWithdraw = async () => {
    if (!ownPending) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'deletion_requests',
        p_record_id: ownPending.id,
      });
      if (error) throw new Error(error.message);
      setOwnPending(null);
      Alert.alert('Withdrawn ✅', 'Your account deletion request has been withdrawn.');
    } catch (e) {
      Alert.alert('Could not withdraw', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.topInset} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={10}>
          <Text style={styles.backGlyph}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Delete Job Seeker Account</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
        ) : ownPending ? (
          <View style={styles.pendingCard}>
            <Text style={styles.pendingEmoji}>⏳</Text>
            <Text style={styles.pendingTitle}>Request pending with Admin</Text>
            <Text style={styles.pendingText}>
              Your account-deletion request is under review by M Divakar Reddy. Your account stays active
              until it is approved. You can withdraw the request anytime.
            </Text>
            <TouchableOpacity disabled={busy} onPress={withdraw} style={styles.withdrawBtn}>
              <Text style={styles.withdrawText}>Withdraw Request</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>How deletion works</Text>
              <Text style={styles.infoBody}>
                Job Seekers cannot delete the account directly. Raise a request with a proper reason —{' '}
                <Text style={styles.bold}>Admin reviews and deletes only when the reason is valid</Text>.
                The mobile number is freed once approved. Recruiters can delete directly from their
                account.
              </Text>
            </View>

            <Text style={styles.label}>Reason for deletion *</Text>
            <View style={styles.reasonList}>
              {DELETION_REASON_OPTIONS.map((option) => (
                <TouchableOpacity
                  key={option}
                  onPress={() => setCategory(option)}
                  style={[styles.reason, category === option && styles.reasonOn]}
                >
                  <Text style={[styles.reasonText, category === option && styles.reasonTextOn]}>
                    {option}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Explain your reason * (20–500 characters)</Text>
            <TextInput
              value={details}
              onChangeText={setDetails}
              placeholder="Write clearly so Admin can review your request…"
              placeholderTextColor="#94a3b8"
              multiline
              style={[styles.input, { minHeight: 130, textAlignVertical: 'top' }]}
            />
            <Text style={styles.counter}>{details.trim().length}/500</Text>

            <TouchableOpacity disabled={busy} onPress={submit} style={[styles.submit, busy && { opacity: 0.6 }]}>
              <Text style={styles.submitText}>{busy ? 'Submitting…' : 'Submit Deletion Request'}</Text>
            </TouchableOpacity>
            <View style={{ height: 44 }} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  topInset: { backgroundColor: colors.primary },
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -3 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 16.5, fontWeight: '900' },
  body: { padding: 16, gap: 10 },
  pendingCard: { alignItems: 'center', gap: 8, backgroundColor: '#fffbeb', borderWidth: 1.5, borderColor: '#fde68a', borderRadius: 16, padding: 22 },
  pendingEmoji: { fontSize: 42 },
  pendingTitle: { fontSize: 17, fontWeight: '900', color: '#92400e' },
  pendingText: { fontSize: 13, color: '#78350f', textAlign: 'center', lineHeight: 19.5, fontWeight: '600' },
  withdrawBtn: { marginTop: 8, borderWidth: 2, borderColor: '#dc2626', borderRadius: 999, paddingHorizontal: 24, paddingVertical: 12, backgroundColor: '#fff' },
  withdrawText: { color: '#dc2626', fontWeight: '900', fontSize: 14 },
  infoCard: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, padding: 14, gap: 6 },
  infoTitle: { fontSize: 14.5, fontWeight: '900', color: '#1e3a5f' },
  infoBody: { fontSize: 13, color: '#1e40af', lineHeight: 19.5 },
  bold: { fontWeight: '900' },
  label: { fontSize: 12.5, fontWeight: '800', color: '#334155', marginTop: 6 },
  reasonList: { gap: 8 },
  reason: { borderWidth: 1.5, borderColor: '#e2e8f0', backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12 },
  reasonOn: { borderColor: '#dc2626', backgroundColor: '#fef2f2' },
  reasonText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  reasonTextOn: { color: '#b91c1c' },
  input: {
    backgroundColor: '#fff', borderColor: '#cbd5e1', borderWidth: 1.5, borderRadius: 12,
    paddingHorizontal: 13, paddingVertical: 12, fontSize: 14.5, color: '#0f172a',
  },
  counter: { fontSize: 11.5, color: '#94a3b8', fontWeight: '800', textAlign: 'right' },
  submit: { backgroundColor: '#dc2626', borderRadius: 999, paddingVertical: 15, alignItems: 'center', marginTop: 6 },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
