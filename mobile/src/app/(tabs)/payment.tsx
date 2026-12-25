import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  type CommerceSettings,
  type PaidPlanId,
  fetchCommerceSettings,
  formatINR,
} from '@/lib/commerce';
import { openExternal } from '@/lib/open';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type Profile = { role: string; name: string; mobile: string; email: string };
type Purchase = {
  id: string;
  plan: string;
  amount_inr: number;
  method: string;
  status: string;
  transaction_id: string;
  purchased_at: string;
  expires_at: string;
};

type ManualMethod = 'upi' | 'payment-link' | 'bank';

const normalizeRef = (value: string) => value.trim().replace(/[\s-]+/g, '').toUpperCase();

const referenceError = (method: ManualMethod, normalized: string): string => {
  if (method === 'upi') {
    return /^\d{12}$/.test(normalized) && !/^(\d)\1{11}$/.test(normalized)
      ? ''
      : 'Enter the exact 12-digit UPI UTR/ref number shown after successful payment. Do not enter your mobile number, UPI ID, order ID or a guessed number.';
  }
  if (normalized.length < 6) return 'Enter the payment/UTR/transaction reference shown after successful payment (minimum 6 characters).';
  if (normalized.length > 100) return 'Payment reference is too long. Please enter only the transaction/UTR reference.';
  if (!/^[A-Z0-9][A-Z0-9._/:]{5,99}$/.test(normalized) || /^(.)\1+$/.test(normalized)) {
    return 'Enter the exact payment/UTR/transaction reference shown after successful payment. Do not enter a guessed or repeated value.';
  }
  return '';
};

const METHOD_LABEL: Record<ManualMethod, string> = {
  upi: 'UPI',
  'payment-link': 'Payment Link',
  bank: 'Bank Transfer',
};

export default function PaymentScreen() {
  const { plan: planParam } = useLocalSearchParams<{ plan?: string }>();
  const [settings, setSettings] = useState<CommerceSettings | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [plan, setPlan] = useState<PaidPlanId>(planParam === 'pro' ? 'pro' : 'starter');
  const [method, setMethod] = useState<ManualMethod>('upi');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refError, setRefError] = useState('');

  const load = useCallback(async () => {
    const [commerce, profiles] = await Promise.all([
      fetchCommerceSettings(),
      supabase.rpc('list_auth_profiles_for_current_user'),
    ]);
    setSettings(commerce);
    const seeker = Array.isArray(profiles)
      ? (profiles as Profile[]).find((p) => p.role === 'seeker')
      : null;
    setProfile(seeker ?? null);
    if (seeker?.mobile) {
      const { data } = await supabase.rpc('list_app_purchases_for_mobile', { p_mobile: seeker.mobile });
      if (Array.isArray(data)) setPurchases(data as Purchase[]);
    }
    // Default method = first enabled manual method
    const p = commerce.payment;
    if (p.upiEnabled) setMethod('upi');
    else if (p.paymentLinkEnabled) setMethod('payment-link');
    else if (p.bankEnabled) setMethod('bank');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  if (!settings) {
    return (
      <View style={styles.screen}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      </View>
    );
  }

  const payment = settings.payment;
  const planCfg = settings.plans[plan];
  const methods: { id: ManualMethod; ready: boolean }[] = [
    { id: 'upi', ready: payment.upiEnabled && Boolean(payment.upiId.trim()) },
    { id: 'payment-link', ready: payment.paymentLinkEnabled && /^https?:\/\//i.test(payment.paymentLink.trim()) },
    { id: 'bank', ready: payment.bankEnabled && Boolean(payment.bankDetails.trim()) },
  ];
  const activeMethods = methods.filter((m) => m.ready);
  const selectedReady = methods.find((m) => m.id === method)?.ready;

  const activeExpiry = purchases
    .filter((p) => p.plan === plan && p.status === 'paid' && new Date(p.expires_at) > new Date())
    .map((p) => p.expires_at)
    .sort()
    .pop();

  const confirmPay = () => {
    if (!profile?.mobile) {
      Alert.alert(
        'Complete your registration',
        'Your account needs your name and 10-digit mobile number before a plan can activate. Please sign out, register again with your mobile, or contact support.',
      );
      return;
    }
    const normalized = normalizeRef(reference);
    const err = referenceError(method, normalized);
    if (err) {
      setRefError(err);
      return;
    }
    setRefError('');
    Alert.alert(
      'Payment Done — Activate Plan?',
      `Plan: ${planCfg.name} • Amount: ${formatINR(planCfg.price)}\nReceiver: ${payment.receiverName}\nMethod: ${METHOD_LABEL[method]}\nReference: ${normalized}\n\nConfirm only after the money has actually left your account.`,
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Activate Plan', onPress: () => void doPurchase(normalized) },
      ],
    );
  };

  const doPurchase = async (normalizedRef: string) => {
    setBusy(true);
    try {
      const expiresAt = new Date(
        Date.now() + planCfg.validityDays * 24 * 60 * 60 * 1000,
      ).toISOString();
      const { data, error } = await supabase.rpc('record_app_purchase', {
        p_role: 'seeker',
        p_name: profile?.name ?? '',
        p_mobile: profile?.mobile ?? '',
        p_email: (profile?.email ?? '').toLowerCase(),
        p_plan: plan,
        p_amount: planCfg.price,
        p_method: METHOD_LABEL[method],
        p_status: 'paid',
        p_transaction_id: normalizedRef,
        p_expires_at: expiresAt,
      });
      if (error) throw new Error(error.message);
      if (data !== true) {
        Alert.alert(
          'Purchase not accepted',
          'The server rejected this purchase. Check: the amount matches exactly, the reference is the real one from your payment (a UTR activates only once), the plan is still ON, and your registration mobile/email match this login.',
        );
        return;
      }
      setReference('');
      Alert.alert(
        'Plan activated ✅',
        `${planCfg.name} is live for ${planCfg.validityDays} days. Expiry will show below after refresh.`,
        [{ text: 'OK', onPress: () => void load() }],
      );
    } catch (e) {
      Alert.alert('Could not activate', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const openLink = (url: string) => {
    openExternal(url, 'Could not open the link.');
  };

  return (
    <>
      <SafeAreaView edges={['top']} style={styles.topInset} />
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      keyboardShouldPersistTaps="handled"
    >
      {/* My plan */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>My Plan</Text>
        {activeExpiry ? (
          <View style={styles.activeBox}>
            <Text style={styles.activePlan}>
              {planCfg.name} plan — active until {new Date(activeExpiry).toLocaleDateString('en-IN')}
            </Text>
            <Text style={styles.activeSub}>
              Paid benefits stop at the exact expiry time and Free activates automatically.
            </Text>
          </View>
        ) : (
          <View style={styles.freeBox}>
            <Text style={styles.freeTitle}>You are on Free</Text>
            <Text style={styles.activeSub}>
              3 full-contact unlocks daily + 7 extra sponsored-reveal jobs. Upgrade any time.
            </Text>
          </View>
        )}
      </View>

      {/* Plan switcher */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>1. Choose your plan</Text>
        <View style={styles.planRow}>
          {(['starter', 'pro'] as PaidPlanId[]).map((id) => {
            const cfg = settings.plans[id];
            const on = plan === id;
            return (
              <TouchableOpacity
                key={id}
                disabled={!cfg.enabled}
                onPress={() => setPlan(id)}
                style={[styles.planPick, on && styles.planPickOn, !cfg.enabled && { opacity: 0.5 }]}
              >
                <Text style={[styles.planPickName, on && { color: '#fff' }]}>{cfg.name}</Text>
                <Text style={[styles.planPickPrice, on && { color: '#fff' }]}>
                  {formatINR(cfg.price)} / {cfg.validityDays}d
                </Text>
                <Text style={[styles.planPickLimit, on && { color: '#e0f2fe' }]}>
                  {cfg.unlimited ? 'Unlimited' : `${cfg.dailyLimit}/day`} contacts
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {activeExpiry && (
          <Text style={styles.note}>
            Renewing the same plan extends from your current expiry — the server adds the new validity on
            top.
          </Text>
        )}
      </View>

      {/* Receiver + method */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>2. Pay {formatINR(planCfg.price)} to</Text>
        <View style={styles.receiverBox}>
          <Text style={styles.receiverLabel}>RECEIVER / PAYEE</Text>
          <Text style={styles.receiverName}>{payment.receiverName}</Text>
          <Text style={styles.receiverAmount}>Exact amount: {formatINR(planCfg.price)}</Text>
        </View>

        {activeMethods.length === 0 && (
          <Text style={styles.noMethod}>
            No payment method is enabled right now. Please contact support.
          </Text>
        )}

        <View style={styles.methodRow}>
          {methods.map((m) => (
            <TouchableOpacity
              key={m.id}
              disabled={!m.ready}
              onPress={() => setMethod(m.id)}
              style={[styles.methodBtn, method === m.id && m.ready && styles.methodBtnOn, !m.ready && { opacity: 0.45 }]}
            >
              <Text style={[styles.methodText, method === m.id && m.ready && { color: '#fff' }]}>
                {m.id === 'upi' ? 'UPI / QR' : m.id === 'payment-link' ? 'Payment Link' : 'Bank Transfer'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {method === 'upi' && payment.upiEnabled && (
          <View style={styles.methodBody}>
            <Text style={styles.methodHint}>Pay to this UPI ID:</Text>
            <Text style={styles.upiId} selectable>
              {payment.upiId}
            </Text>
            {payment.qrImageUrl ? (
              <Image source={{ uri: payment.qrImageUrl }} style={styles.qr} resizeMode="contain" />
            ) : null}
          </View>
        )}
        {method === 'payment-link' && payment.paymentLinkEnabled && (
          <View style={styles.methodBody}>
            <Text style={styles.methodHint}>Open the payment link, pay, then come back with the reference.</Text>
            <TouchableOpacity style={styles.linkBtn} onPress={() => openLink(payment.paymentLink)}>
              <Text style={styles.linkBtnText}>Open Payment Link 🔗</Text>
            </TouchableOpacity>
          </View>
        )}
        {method === 'bank' && payment.bankEnabled && (
          <View style={styles.methodBody}>
            <Text style={styles.methodHint}>Transfer to these bank details:</Text>
            <Text style={styles.bankText} selectable>
              {payment.bankDetails}
            </Text>
          </View>
        )}
        {payment.googlePlay.enabled && (
          <View style={styles.playNote}>
            <Text style={styles.playNoteText}>
              Google Play Billing ({formatINR(planCfg.price)} subscription or 30-day pass) becomes available
              inside the installed Android app from Google Play.
            </Text>
          </View>
        )}
        <Text style={styles.instructions}>{payment.instructions}</Text>
      </View>

      {/* Reference + activate */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>3. Enter transaction reference</Text>
        <Text style={styles.methodHint}>
          {method === 'upi'
            ? 'After payment, enter the exact 12-digit UPI UTR shown by your UPI app.'
            : 'After payment, enter the exact transaction/reference ID from your payment receipt.'}
        </Text>
        <TextInput
          value={reference}
          onChangeText={(t) => {
            setReference(t);
            if (refError) setRefError('');
          }}
          placeholder={method === 'upi' ? '12-digit UPI UTR' : 'Transaction reference'}
          placeholderTextColor="#94a3b8"
          autoCapitalize="characters"
          style={[styles.input, refError && styles.inputError]}
        />
        {refError ? <Text style={styles.refError}>{refError}</Text> : null}
        <TouchableOpacity
          disabled={busy || !selectedReady}
          onPress={confirmPay}
          style={[styles.activateBtn, (busy || !selectedReady) && { opacity: 0.55 }]}
        >
          <Text style={styles.activateText}>
            {busy ? 'Activating…' : `Payment Done — Activate Plan (${formatINR(planCfg.price)})`}
          </Text>
        </TouchableOpacity>
        <Text style={styles.fineprint}>
          Activation is instant for genuine payments. A UPI/UTR reference can activate only one purchase —
          never share your reference with anyone.
        </Text>
      </View>

      {/* History */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Payment history</Text>
        {purchases.length === 0 ? (
          <Text style={styles.emptyHistory}>
            No payments yet. Your Starter and Pro payments will be listed here with transaction IDs and
            expiry dates.
          </Text>
        ) : (
          purchases.map((p) => (
            <View key={p.id} style={styles.histRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.histPlan}>
                  {p.plan === 'pro' ? 'Pro' : 'Starter'} • ₹{Number(p.amount_inr) || 0} • {p.method}
                </Text>
                <Text style={styles.histMeta}>
                  {p.transaction_id} • {new Date(p.purchased_at).toLocaleDateString('en-IN')}
                  {p.expires_at ? ` → till ${new Date(p.expires_at).toLocaleDateString('en-IN')}` : ''}
                </Text>
              </View>
              <View
                style={[
                  styles.histStatus,
                  { backgroundColor: p.status === 'paid' ? '#dcfce7' : p.status === 'pending' ? '#fef3c7' : '#fee2e2' },
                ]}
              >
                <Text
                  style={{
                    fontSize: 9.5,
                    fontWeight: '900',
                    color: p.status === 'paid' ? '#166534' : p.status === 'pending' ? '#92400e' : '#b91c1c',
                  }}
                >
                  {(p.status ?? '').toUpperCase()}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>

      <TouchableOpacity style={styles.backPlans} onPress={() => router.back()}>
        <Text style={styles.backPlansText}>← Back to Plans</Text>
      </TouchableOpacity>
      <View style={{ height: 36 }} />
    </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  topInset: { backgroundColor: colors.primary },
  screen: { flex: 1, backgroundColor: '#f0f7ff' },
  body: { padding: 14, gap: 12 },
  card: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', padding: 15, gap: 10 },
  cardTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  activeBox: { backgroundColor: '#ecfdf5', borderWidth: 1.5, borderColor: '#a7f3d0', borderRadius: 12, padding: 12, gap: 4 },
  activePlan: { fontSize: 14, fontWeight: '900', color: '#065f46' },
  freeBox: { backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, gap: 4 },
  freeTitle: { fontSize: 14, fontWeight: '900', color: '#0f172a' },
  activeSub: { fontSize: 12, color: '#64748b', lineHeight: 17, fontWeight: '600' },
  planRow: { flexDirection: 'row', gap: 10 },
  planPick: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    gap: 3,
  },
  planPickOn: { backgroundColor: '#0284c7', borderColor: '#0284c7' },
  planPickName: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  planPickPrice: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  planPickLimit: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  note: { fontSize: 11.5, color: '#94a3b8', fontWeight: '600', lineHeight: 16 },
  receiverBox: { backgroundColor: '#0f172a', borderRadius: 12, padding: 13, gap: 3 },
  receiverLabel: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1, color: '#7dd3fc' },
  receiverName: { fontSize: 17, fontWeight: '900', color: '#fff' },
  receiverAmount: { fontSize: 13.5, fontWeight: '900', color: '#fbbf24', marginTop: 2 },
  noMethod: { fontSize: 13, color: '#b91c1c', fontWeight: '800' },
  methodRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  methodBtn: {
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  methodBtnOn: { backgroundColor: '#059669', borderColor: '#059669' },
  methodText: { fontSize: 12.5, fontWeight: '900', color: '#475569' },
  methodBody: { gap: 8, backgroundColor: '#f8fafc', borderRadius: 12, padding: 12 },
  methodHint: { fontSize: 12, color: '#64748b', fontWeight: '700', lineHeight: 17 },
  upiId: { fontSize: 15, fontWeight: '900', color: '#0f172a', fontFamily: 'monospace', flexShrink: 1 },
  qr: { width: 180, height: 180, alignSelf: 'center', borderRadius: 10, backgroundColor: '#fff' },
  bankText: { fontSize: 13, color: '#0f172a', fontWeight: '700', lineHeight: 20 },
  linkBtn: { backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  linkBtnText: { color: '#fff', fontWeight: '900', fontSize: 13.5 },
  playNote: { backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe', borderRadius: 10, padding: 10 },
  playNoteText: { fontSize: 11.5, color: '#5b21b6', fontWeight: '700', lineHeight: 16 },
  instructions: { fontSize: 12, color: '#64748b', lineHeight: 17.5, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: 1,
  },
  inputError: { borderColor: '#dc2626' },
  refError: { fontSize: 12, color: '#dc2626', fontWeight: '700', lineHeight: 17 },
  activateBtn: { backgroundColor: '#059669', borderRadius: 999, paddingVertical: 16, alignItems: 'center' },
  activateText: { color: '#fff', fontWeight: '900', fontSize: 15 },
  fineprint: { fontSize: 11, color: '#94a3b8', lineHeight: 16, fontWeight: '600' },
  emptyHistory: { fontSize: 12.5, color: '#94a3b8', lineHeight: 18, fontWeight: '600' },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f8fafc', borderRadius: 10, padding: 11 },
  histPlan: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
  histMeta: { fontSize: 11, color: '#64748b', fontWeight: '600', marginTop: 2 },
  histStatus: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  backPlans: { alignItems: 'center', paddingVertical: 12 },
  backPlansText: { fontSize: 13.5, fontWeight: '900', color: '#0284c7' },
});
