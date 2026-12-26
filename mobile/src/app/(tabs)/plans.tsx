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
import { router } from 'expo-router';
import {
  type CommerceSettings,
  type PaidPlanId,
  fetchCommerceSettings,
  formatINR,
} from '@/lib/commerce';
import { loadTierInfo } from '@/lib/reveal';
import { openExternal } from '@/lib/open';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const FAQ = [
  {
    q: 'When does my plan start?',
    a: 'For UPI/bank, immediately after you tap Payment Done — Activate Plan. The expiry date appears in the Active Plan card at the top of this page.',
  },
  {
    q: 'Can I renew before expiry?',
    a: 'Yes. Renewing the same plan extends from your current expiry. The server adds the new validity on top.',
  },
  {
    q: 'What happens at expiry?',
    a: 'Paid benefits stop at the exact expiry time and Free activates automatically. You do not need to logout or create a new account.',
  },
  {
    q: 'Why is there an Apply ad?',
    a: 'Paid plans remove browsing and contact-reveal ads. For application safety and sponsorship, Apply Now still shows one sponsored ad on every plan.',
  },
];

type ManualMethod = 'upi' | 'payment-link' | 'bank';

const METHOD_LABEL: Record<ManualMethod, string> = {
  upi: 'UPI',
  'payment-link': 'Payment Link',
  bank: 'Bank Transfer',
};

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

const validateReference = (raw: string): string => {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) return 'Enter the payment/UTR/transaction reference shown after successful payment.';
  if (normalized.length < 6) return 'Enter the payment/UTR/transaction reference (minimum 6 characters).';
  if (normalized.length > 100) return 'Payment reference is too long. Please enter only the transaction/UTR reference.';
  if (/^(.)\1+$/.test(normalized)) return 'Enter the exact payment/UTR/transaction reference shown after successful payment.';
  return '';
};

/**
 * My Plan & Subscription — ONE page for everything plan-related:
 *   1. Active Plan Card (top) — plan, status badge, expiry, remaining days
 *   2. Available Plans & Benefits — cards + comparison
 *   3. Payment & activation (UPI / Link / Bank) + history
 * Replaces the old separate "Plans & Benefits" and "Payment & My Plan" pages.
 */
export default function PlansScreen() {
  const [settings, setSettings] = useState<CommerceSettings | null>(null);
  const [tier, setTier] = useState<Awaited<ReturnType<typeof loadTierInfo>> | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>('starter');
  const [stepsOpen, setStepsOpen] = useState(false);
  const [method, setMethod] = useState<ManualMethod>('upi');
  const [reference, setReference] = useState('');
  const [refError, setRefError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [commerce, tierInfo, profiles] = await Promise.all([
      fetchCommerceSettings(),
      loadTierInfo(),
      supabase.rpc('list_auth_profiles_for_current_user'),
    ]);
    setSettings(commerce);
    setTier(tierInfo);
    const seeker = Array.isArray(profiles.data)
      ? (profiles.data as Profile[]).find((p) => p.role === 'seeker')
      : null;
    setProfile(seeker ?? null);
    if (seeker?.mobile) {
      const { data } = await supabase.rpc('list_app_purchases_for_mobile', {
        p_mobile: seeker.mobile,
      });
      if (Array.isArray(data)) setPurchases(data as Purchase[]);
    }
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

  if (!settings || !tier) {
    return (
      <View style={styles.screen}>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      </View>
    );
  }

  const payment = settings.payment;
  const planCfg = settings.plans[selectedPlan];
  const methods: { id: ManualMethod; ready: boolean }[] = [
    { id: 'upi', ready: payment.upiEnabled && Boolean(payment.upiId.trim()) },
    { id: 'payment-link', ready: payment.paymentLinkEnabled && /^https?:\/\//i.test(payment.paymentLink.trim()) },
    { id: 'bank', ready: payment.bankEnabled && Boolean(payment.bankDetails.trim()) },
  ];
  const activeMethods = methods.filter((m) => m.ready);
  const selectedReady = methods.find((m) => m.id === method)?.ready;

  // ── Active plan card data ────────────────────────────────────────────
  const activePaid =
    tier.tier !== 'free' && tier.activeUntil && new Date(tier.activeUntil) > new Date();
  const daysLeft = tier.activeUntil
    ? Math.max(0, Math.ceil((new Date(tier.activeUntil).getTime() - Date.now()) / 86400000))
    : 0;
  const activeBadge = activePaid
    ? { label: 'ACTIVE', bg: '#DCFCE7', fg: '#166534' }
    : tier.tier !== 'free'
      ? { label: 'EXPIRED', bg: '#FEE2E2', fg: '#B91C1C' }
      : { label: 'FREE', bg: '#E2E8F0', fg: '#334155' };
  const activePlanName = tier.tier === 'free' ? 'Free' : settings.plans[tier.tier].name;

  const confirmPay = () => {
    if (!profile?.mobile) {
      Alert.alert(
        'Registration required',
        'Your account needs your name and 10-digit mobile number before a plan can activate. Please sign out, register again with your mobile, or contact support.',
      );
      return;
    }
    const normalized = reference.trim().toUpperCase().replace(/\s+/g, '');
    const err = validateReference(normalized);
    if (err) {
      setRefError(err);
      return;
    }
    Alert.alert(
      'Confirm payment',
      `Plan: ${planCfg.name} • Amount: ${formatINR(planCfg.price)}\nReceiver: ${payment.receiverName}\nMethod: ${METHOD_LABEL[method]}\nReference: ${normalized}\n\nConfirm only after the money has actually left your account.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Activate Plan', style: 'default', onPress: () => void activate(normalized) },
      ],
    );
  };

  const activate = async (normalized: string) => {
    setBusy(true);
    try {
      const expiresAt = new Date(
        tier.activeUntil && new Date(tier.activeUntil) > new Date()
          ? new Date(new Date(tier.activeUntil).getTime() + planCfg.validityDays * 86400000)
          : Date.now() + planCfg.validityDays * 86400000,
      );
      const { data, error } = await supabase.rpc('record_app_purchase', {
        p_role: 'seeker',
        p_name: profile?.name ?? '',
        p_mobile: profile?.mobile ?? '',
        p_email: (profile?.email ?? '').toLowerCase(),
        p_plan: selectedPlan,
        p_amount: planCfg.price,
        p_method: METHOD_LABEL[method],
        p_status: 'paid',
        p_transaction_id: normalized,
        p_expires_at: expiresAt.toISOString(),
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
      await load();
      Alert.alert(
        'Plan activated ✅',
        `${planCfg.name} is active until ${expiresAt.toLocaleDateString('en-IN')}. Enjoy your benefits!`,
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
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      keyboardShouldPersistTaps="handled"
    >
      {/* ── 1. ACTIVE PLAN CARD ─────────────────────────────────────────── */}
      <Text style={styles.sectionLabel}>1 · MY ACTIVE PLAN</Text>
      <View style={styles.activeCard}>
        <View style={styles.activeTop}>
          <Text style={styles.activePlanName}>{activePlanName} Plan</Text>
          <View style={[styles.activeBadge, { backgroundColor: activeBadge.bg }]}>
            <Text style={[styles.activeBadgeText, { color: activeBadge.fg }]}>{activeBadge.label}</Text>
          </View>
        </View>
        {activePaid ? (
          <>
            <Text style={styles.activeMeta}>
              Valid till {new Date(tier.activeUntil as string).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              {' · '}
              <Text style={styles.activeDays}>{daysLeft} day{daysLeft === 1 ? '' : 's'} remaining</Text>
            </Text>
            <Text style={styles.activeSub}>
              {settings.plans[tier.tier as 'starter' | 'pro'].unlimited
                ? 'Unlimited'
                : `${settings.plans[tier.tier as 'starter' | 'pro'].dailyLimit}/day`}{' '}
              direct hiring contacts • no browse/reveal ads. Paid benefits stop at the exact expiry time
              and Free activates automatically.
            </Text>
          </>
        ) : (
          <Text style={styles.activeSub}>
            3 full-contact unlocks daily + 7 extra sponsored-reveal jobs. Upgrade below any time.
          </Text>
        )}
      </View>

      {/* ── 2. AVAILABLE PLANS & BENEFITS ───────────────────────────────── */}
      <Text style={styles.sectionLabel}>2 · AVAILABLE PLANS &amp; BENEFITS</Text>
      <View style={styles.planCards}>
        {/* Free card */}
        <View style={[styles.planCard, tier.tier === 'free' && styles.planCardCurrent]}>
          <View style={[styles.planBadge, { backgroundColor: '#64748b' }]}>
            <Text style={styles.planBadgeText}>FREE</Text>
          </View>
          <Text style={styles.planName}>Free</Text>
          <Text style={styles.planPrice}>₹0</Text>
          <Text style={styles.planValidity}>always free</Text>
          <View style={styles.planFeatList}>
            <Text style={styles.planFeat}>• 3 full-contact unlocks daily</Text>
            <Text style={styles.planFeat}>• 7 extra sponsored-reveal jobs daily</Text>
            <Text style={styles.planFeat}>• Apply Now shows one sponsored ad</Text>
            <Text style={styles.planFeat}>• Save vacancies, Applied Jobs tracking</Text>
          </View>
          <View style={[styles.planCta, { backgroundColor: '#f1f5f9' }]}>
            <Text style={[styles.planCtaText, { color: '#475569' }]}>
              {tier.tier === 'free' ? '✓ Your current plan' : 'Default after expiry'}
            </Text>
          </View>
        </View>

        {(['starter', 'pro'] as PaidPlanId[]).map((id) => {
          const plan = settings.plans[id];
          const pro = id === 'pro';
          const isCurrent = tier.tier === id && activePaid;
          const selected = selectedPlan === id;
          return (
            <TouchableOpacity
              key={id}
              activeOpacity={0.85}
              disabled={!plan.enabled}
              onPress={() => setSelectedPlan(id)}
              style={[
                styles.planCard,
                pro && styles.planCardPro,
                plan.popular && styles.planCardPopular,
                selected && styles.planCardSelected,
              ]}
            >
              {plan.popular && (
                <View style={styles.popularRibbon}>
                  <Text style={styles.popularRibbonText}>MOST POPULAR</Text>
                </View>
              )}
              <View style={styles.planBadgeRow}>
                <View style={[styles.planBadge, { backgroundColor: pro ? '#7c3aed' : '#0284c7' }]}>
                  <Text style={styles.planBadgeText}>{pro ? 'PRO' : 'STARTER'}</Text>
                </View>
                {isCurrent ? (
                  <View style={[styles.selectedChip, { backgroundColor: '#16a34a' }]}>
                    <Text style={styles.selectedChipText}>✓ CURRENT</Text>
                  </View>
                ) : selected ? (
                  <View style={styles.selectedChip}>
                    <Text style={styles.selectedChipText}>✓ SELECTED</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.planName}>{plan.name}</Text>
              <Text style={styles.planPrice}>{formatINR(plan.price)}</Text>
              <Text style={styles.planValidity}>for {plan.validityDays} days</Text>
              <View style={styles.planFeatList}>
                <Text style={styles.planFeat}>
                  • {plan.unlimited ? 'Unlimited' : `${plan.dailyLimit}/day`} direct hiring contacts
                </Text>
                {plan.features.slice(0, 5).map((f, i) => (
                  <Text key={i} style={styles.planFeat}>• {f}</Text>
                ))}
              </View>
              <TouchableOpacity
                disabled={!plan.enabled}
                onPress={() => {
                  setSelectedPlan(id);
                  setStepsOpen(true);
                }}
                style={[styles.planCta, selected && styles.planCtaSelected, !plan.enabled && { backgroundColor: '#e2e8f0' }]}
              >
                <Text style={[styles.planCtaText, selected && { color: '#fff' }, !plan.enabled && { color: '#94a3b8' }]}>
                  {!plan.enabled
                    ? 'Purchase OFF'
                    : isCurrent
                      ? `Renew ${plan.name}`
                      : selected
                        ? 'Pay below ↓'
                        : `Select ${plan.name}`}
                </Text>
              </TouchableOpacity>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Quick comparison */}
      <View style={styles.tableCard}>
        <View style={styles.tableHead}>
          <Text style={styles.stepLabel}>QUICK COMPARISON</Text>
          <Text style={styles.h2Small}>
            Difference between Free, {settings.plans.starter.name} and {settings.plans.pro.name}
          </Text>
        </View>
        {[
          { label: 'Price', values: ['₹0', `${formatINR(settings.plans.starter.price)}`, `${formatINR(settings.plans.pro.price)}`] },
          {
            label: 'Validity',
            values: ['Always', `${settings.plans.starter.validityDays} days`, `${settings.plans.pro.validityDays} days`],
          },
          {
            label: 'Hiring contacts',
            values: [
              '3/day + 7 sponsored',
              settings.plans.starter.unlimited ? 'Unlimited' : `${settings.plans.starter.dailyLimit}/day`,
              settings.plans.pro.unlimited ? 'Unlimited' : `${settings.plans.pro.dailyLimit}/day`,
            ],
          },
          { label: 'Phone & email', values: ['Unlock with ads', 'Open directly', 'Open directly'] },
          { label: 'Ads', values: ['Browse + reveal ads', 'No browse/reveal ads', 'No browse/reveal ads'] },
          { label: 'Payment', values: ['Not needed', 'UPI / Link / Bank / Play', 'UPI / Link / Bank / Play'] },
          {
            label: 'Best for',
            values: ['Trying the app', 'Regular daily applications', 'Serious daily job hunting'],
          },
        ].map((row) => (
          <View key={row.label} style={styles.tableRow}>
            <Text style={styles.tableLabel}>{row.label}</Text>
            {row.values.map((v, i) => (
              <Text key={i} style={styles.tableValue}>
                {v}
              </Text>
            ))}
          </View>
        ))}
      </View>

      {/* ── 3. PAYMENT & ACTIVATION ─────────────────────────────────────── */}
      <Text style={styles.sectionLabel}>3 · PAY {formatINR(planCfg.price)} &amp; ACTIVATE {planCfg.name.toUpperCase()}</Text>
      <View style={styles.payCard}>
        <Text style={styles.payStepTitle}>a. Pay to this receiver</Text>
        <View style={styles.receiverBox}>
          <Text style={styles.receiverLabel}>RECEIVER / PAYEE</Text>
          <Text style={styles.receiverName}>{payment.receiverName}</Text>
          <Text style={styles.receiverAmount}>Exact amount: {formatINR(planCfg.price)}</Text>
        </View>

        {activeMethods.length === 0 && (
          <Text style={styles.noMethod}>No payment method is enabled right now. Please contact support.</Text>
        )}

        <Text style={styles.payStepTitle}>b. Choose method</Text>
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
        <Text style={styles.instructions}>{payment.instructions}</Text>

        <Text style={styles.payStepTitle}>c. Enter transaction reference</Text>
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
          style={[styles.refInput, refError && styles.refInputError]}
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
        {tier.tier !== 'free' && (
          <Text style={styles.renewNote}>
            Renewing the same plan extends from your current expiry — the server adds the new validity on top.
          </Text>
        )}
      </View>

      {/* Payment history */}
      <View style={styles.payCard}>
        <Text style={styles.payStepTitle}>Payment history</Text>
        {purchases.length === 0 ? (
          <Text style={styles.noMethod}>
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

      {/* Collapsible 5-step guide */}
      <TouchableOpacity
        style={styles.stepsToggle}
        activeOpacity={0.85}
        onPress={() => setStepsOpen((v) => !v)}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.stepLabelGreen}>HOW PAYMENT WORKS — 5 SIMPLE STEPS</Text>
          <Text style={styles.stepsToggleSub}>
            {stepsOpen ? 'Tap to hide the steps' : 'Tap to view the 5 steps · under a minute'}
          </Text>
        </View>
        <Text style={styles.stepsChevron}>{stepsOpen ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      {stepsOpen ? (
        <View style={styles.stepsCard}>
          {[
            'Select your plan in section 2 above.',
            'Pay the exact amount: UPI / Payment Link / Bank Transfer (or Google Play inside the app).',
            'Check the receiver name and amount shown in section 3.',
            'Enter the transaction reference (UPI UTR) exactly as shown after payment.',
            'Tap Payment Done — Activate Plan. Your plan activates instantly.',
          ].map((s, i) => (
            <View key={i} style={styles.stepRow}>
              <View style={styles.stepNum}>
                <Text style={styles.stepNumText}>{i + 1}</Text>
              </View>
              <Text style={styles.stepText}>{s}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* FAQ */}
      <Text style={styles.stepLabelViolet}>COMMON QUESTIONS</Text>
      <Text style={styles.h2}>Plan and payment doubts — clear answers</Text>
      <View style={styles.faqGrid}>
        {FAQ.map((item) => (
          <View key={item.q} style={styles.faqCard}>
            <Text style={styles.faqQ}>✅ {item.q}</Text>
            <Text style={styles.faqA}>{item.a}</Text>
          </View>
        ))}
      </View>

      {/* Notes */}
      <View style={[styles.noteCard, { borderColor: '#e2e8f0', backgroundColor: '#fff' }]}>
        <Text style={styles.noteTitle}>Why are contacts protected?</Text>
        <Text style={styles.noteBody}>
          Masking helps reduce spam calls. Free users unlock with ads; paid users open contacts directly
          within their plan limit.
        </Text>
      </View>
      <View style={[styles.noteCard, { borderColor: '#e2e8f0', backgroundColor: '#fff' }]}>
        <Text style={styles.noteTitle}>Founder-verified vacancies</Text>
        <Text style={styles.noteBody}>
          Member-submitted vacancies go live only after Admin approval by App Founder{' '}
          <Text style={styles.bold}>M Divakar Reddy</Text>.
        </Text>
      </View>

      <View style={{ height: 36 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f0f7ff' },
  body: { padding: 14, gap: 10 },
  sectionLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 1.2, color: '#0369a1', marginTop: 6 },
  stepLabel: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#0369a1' },
  activeCard: {
    backgroundColor: '#fff', borderRadius: 18, borderWidth: 1.5, borderColor: '#bfdbfe',
    padding: 16, gap: 8,
  },
  activeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  activePlanName: { fontSize: 19, fontWeight: '900', color: '#0f172a' },
  activeBadge: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  activeBadgeText: { fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  activeMeta: { fontSize: 13.5, fontWeight: '800', color: '#334155' },
  activeDays: { color: '#16a34a', fontWeight: '900' },
  activeSub: { fontSize: 12.5, color: '#475569', lineHeight: 18.5, fontWeight: '600' },
  planCards: { gap: 12 },
  planCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1.5, borderColor: '#e2e8f0', padding: 16, gap: 8 },
  planCardCurrent: { borderColor: '#86efac', borderWidth: 2 },
  planCardPro: { borderColor: '#ddd6fe' },
  planCardSelected: { borderColor: '#0284c7', borderWidth: 3, backgroundColor: '#f0f9ff' },
  planBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  selectedChip: { backgroundColor: '#0284c7', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  selectedChipText: { fontSize: 9.5, fontWeight: '900', color: '#fff', letterSpacing: 0.6 },
  planCtaSelected: { backgroundColor: '#0284c7' },
  planCardPopular: { borderColor: '#fbbf24', shadowColor: '#f59e0b', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  popularRibbon: { position: 'absolute', top: 12, right: 12, backgroundColor: '#f59e0b', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  popularRibbonText: { fontSize: 9, fontWeight: '900', color: '#0f172a', letterSpacing: 0.6 },
  planBadge: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  planBadgeText: { fontSize: 10, fontWeight: '900', color: '#fff', letterSpacing: 0.8 },
  planName: { fontSize: 17, fontWeight: '900', color: '#0f172a' },
  planPrice: { fontSize: 30, fontWeight: '900', color: '#0f172a' },
  planValidity: { fontSize: 12.5, fontWeight: '700', color: '#64748b', marginTop: -5 },
  planFeatList: { gap: 5, marginTop: 4 },
  planFeat: { fontSize: 12.5, color: '#334155', lineHeight: 17.5, fontWeight: '600' },
  planCta: { backgroundColor: '#0f172a', borderRadius: 999, paddingVertical: 13, alignItems: 'center', marginTop: 6 },
  planCtaText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  tableCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden', marginTop: 6 },
  tableHead: { backgroundColor: '#eff6ff', padding: 14, borderBottomWidth: 1, borderBottomColor: '#dbeafe' },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#f1f5f9', paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  tableLabel: { flex: 1.1, fontSize: 11, fontWeight: '900', color: '#64748b', textTransform: 'uppercase' },
  tableValue: { flex: 1, fontSize: 11.5, fontWeight: '700', color: '#0f172a' },
  payCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1.5, borderColor: '#e2e8f0', padding: 16, gap: 9 },
  payStepTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a', marginTop: 2 },
  receiverBox: { backgroundColor: '#f0fdf4', borderRadius: 14, borderWidth: 1.5, borderColor: '#bbf7d0', padding: 13, gap: 3 },
  receiverLabel: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1.1, color: '#15803d' },
  receiverName: { fontSize: 16.5, fontWeight: '900', color: '#0f172a' },
  receiverAmount: { fontSize: 12.5, fontWeight: '800', color: '#166534' },
  noMethod: { fontSize: 12.5, color: '#b45309', fontWeight: '700', lineHeight: 18 },
  methodRow: { flexDirection: 'row', gap: 8 },
  methodBtn: { flex: 1, borderWidth: 1.5, borderColor: '#cbd5e1', borderRadius: 12, paddingVertical: 10, alignItems: 'center', backgroundColor: '#f8fafc' },
  methodBtnOn: { backgroundColor: '#0284c7', borderColor: '#0284c7' },
  methodText: { fontSize: 12, fontWeight: '900', color: '#334155' },
  methodBody: { backgroundColor: '#f8fafc', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 6 },
  methodHint: { fontSize: 12, color: '#475569', fontWeight: '700', lineHeight: 17 },
  upiId: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  qr: { width: 150, height: 150, alignSelf: 'center', borderRadius: 12, backgroundColor: '#fff' },
  linkBtn: { backgroundColor: '#0284c7', borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  linkBtnText: { color: '#fff', fontWeight: '900', fontSize: 13.5 },
  bankText: { fontSize: 13, fontWeight: '800', color: '#0f172a', lineHeight: 19 },
  instructions: { fontSize: 11.5, color: '#64748b', lineHeight: 16.5, fontWeight: '600' },
  refInput: {
    backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#cbd5e1', borderRadius: 12,
    paddingHorizontal: 13, paddingVertical: 12, fontSize: 15, color: '#0f172a', letterSpacing: 1,
  },
  refInputError: { borderColor: '#dc2626', backgroundColor: '#fef2f2' },
  refError: { fontSize: 11.5, fontWeight: '800', color: '#dc2626' },
  activateBtn: { backgroundColor: '#059669', borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  activateText: { color: '#fff', fontWeight: '900', fontSize: 14.5 },
  fineprint: { fontSize: 11, color: '#64748b', lineHeight: 16, fontWeight: '600' },
  renewNote: { fontSize: 11.5, color: '#047857', fontWeight: '700', lineHeight: 16 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  histPlan: { fontSize: 12.5, fontWeight: '900', color: '#0f172a' },
  histMeta: { fontSize: 10.5, color: '#64748b', fontWeight: '700', marginTop: 1 },
  histStatus: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  stepsToggle: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16,
    borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  stepsToggleSub: { marginTop: 3, fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  stepsChevron: { fontSize: 18, fontWeight: '900', color: '#16a34a' },
  stepLabelGreen: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#047857' },
  stepLabelViolet: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#6d28d9', marginTop: 10 },
  stepsCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 11 },
  stepRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#047857', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  stepText: { flex: 1, fontSize: 13, color: '#334155', lineHeight: 18.5, fontWeight: '600' },
  h2: { fontSize: 20, fontWeight: '900', color: '#0f172a', lineHeight: 25 },
  h2Small: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginTop: 3 },
  faqGrid: { gap: 10 },
  faqCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 6 },
  faqQ: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  faqA: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
  noteCard: { borderRadius: 16, borderWidth: 1.5, padding: 14, gap: 5 },
  noteTitle: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  noteBody: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
  bold: { fontWeight: '900' },
});
