import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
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
import { fetchPlayProduct, payWithRazorpay, purchaseOnGooglePlay, recordStorePayment } from '@/lib/billing';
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

/**
 * My Plan & Subscription — ONE page for everything plan-related:
 *   1. Active Plan Card (top) — plan, status badge, expiry, remaining days
 *   2. Available Plans & Benefits — cards + comparison
 *   3. Payment & activation (UPI / Link / Bank) + history
 * Replaces the old separate "Plans & Benefits" and "Payment & My Plan" pages.
 */
export default function PlansScreen() {
  const selectedPlanRef = useRef<PaidPlanId>('starter');
  const [settings, setSettings] = useState<CommerceSettings | null>(null);
  const [tier, setTier] = useState<Awaited<ReturnType<typeof loadTierInfo>> | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>('starter');
  const [stepsOpen, setStepsOpen] = useState(false);
  const [payBusy, setPayBusy] = useState<'none' | 'play' | 'razorpay'>('none');
  const [playProduct, setPlayProduct] = useState<{ title: string; displayPrice: string } | null>(null);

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
    // Play Billing product card (null when Play services unavailable).
    const gp = commerce.payment.googlePlay;
    const sku = selectedPlanRef.current === 'pro' ? gp.proSubscriptionId : gp.starterSubscriptionId;
    void fetchPlayProduct(sku).then(setPlayProduct);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    selectedPlanRef.current = selectedPlan;
    const gp = settings?.payment.googlePlay;
    if (gp) {
      const sku = selectedPlan === 'pro' ? gp.proSubscriptionId : gp.starterSubscriptionId;
      void fetchPlayProduct(sku).then(setPlayProduct);
    }
  }, [selectedPlan, settings?.payment.googlePlay]);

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
  const gp = payment.googlePlay;
  const playSku = selectedPlan === 'pro' ? gp.proSubscriptionId : gp.starterSubscriptionId;
  const razorReady = payment.razorpay.enabled && Boolean(payment.razorpay.keyId.trim());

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

  const ensureProfile = (): boolean => {
    if (profile?.mobile && profile.name) return true;
    Alert.alert(
      'Registration required',
      'Your account needs your name and 10-digit mobile number before a plan can activate. Please sign out, register again with your mobile, or contact support.',
    );
    return false;
  };

  const finalizePurchase = async (
    method: 'Google Play' | 'Razorpay',
    reference: string,
  ): Promise<boolean> => {
    const result = await recordStorePayment({
      role: 'seeker',
      name: profile?.name ?? '',
      mobile: profile?.mobile ?? '',
      email: profile?.email ?? '',
      plan: selectedPlan,
      amountInr: planCfg.price,
      method,
      reference,
    });
    if (!result.ok) {
      Alert.alert('Purchase not recorded', result.message ?? 'Please try again.');
      return false;
    }
    await load();
    Alert.alert('Plan activated ✅', `${planCfg.name} is active. Payment ${method}: ${reference}`);
    return true;
  };

  const payViaGooglePlay = async () => {
    if (!ensureProfile()) return;
    if (!gp.enabled || !playSku) {
      Alert.alert('Google Play Billing is OFF', 'Admin has not enabled Play Billing yet — use Razorpay.');
      return;
    }
    setPayBusy('play');
    try {
      const { status, reference } = await purchaseOnGooglePlay(playSku);
      if (status === 'completed' && reference) await finalizePurchase('Google Play', reference);
      else if (status === 'cancelled') Alert.alert('Purchase cancelled', 'No payment was made.');
      else if (status === 'unavailable') {
        Alert.alert(
          'Play Billing unavailable',
          'Google Play Billing could not start here. Update the app from the Play Store and try again, or use Razorpay.',
        );
      } else Alert.alert('Purchase failed', 'Google Play could not complete the purchase. No payment was made.');
    } finally {
      setPayBusy('none');
    }
  };

  const payViaRazorpay = async () => {
    if (!ensureProfile()) return;
    if (!razorReady) {
      Alert.alert('Razorpay is OFF', 'Admin has not enabled Razorpay yet — use Google Play Billing.');
      return;
    }
    setPayBusy('razorpay');
    try {
      const { status, reference } = await payWithRazorpay({
        keyId: payment.razorpay.keyId.trim(),
        amountInr: planCfg.price,
        planName: planCfg.name,
        buyerName: profile?.name,
        buyerEmail: profile?.email,
        buyerMobile: profile?.mobile ? `+91${profile.mobile}` : '',
      });
      if (status === 'completed' && reference) await finalizePurchase('Razorpay', reference);
      else if (status === 'cancelled') Alert.alert('Payment cancelled', 'No payment was made.');
      else if (status === 'unavailable') {
        Alert.alert('Razorpay unavailable', 'The Razorpay module is not available in this build. Use Google Play Billing.');
      } else Alert.alert('Payment failed', 'Razorpay could not complete the payment. No payment was made.');
    } finally {
      setPayBusy('none');
    }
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
        <Text style={styles.payStepTitle}>Choose how to pay — Google Play or Razorpay</Text>
        <Text style={styles.methodHint}>
          Plan: {planCfg.name} • Amount: {formatINR(planCfg.price)} • Validity: {planCfg.validityDays} days. The
          expiry date is added on top of your current plan when you renew.
        </Text>

        <TouchableOpacity
          style={[styles.payBtn, styles.payBtnPlay, payBusy !== 'none' && { opacity: 0.55 }]}
          disabled={payBusy !== 'none'}
          onPress={() => void payViaGooglePlay()}
          activeOpacity={0.85}
        >
          {payBusy === 'play' ? <ActivityIndicator color="#fff" /> : null}
          <Text style={styles.payBtnText}>
            {payBusy === 'play'
              ? 'Opening Google Play…'
              : playProduct
                ? `▶  Google Play — ${playProduct.displayPrice || formatINR(planCfg.price)}`
                : '▶  Pay with Google Play Billing'}
          </Text>
          {playProduct ? <Text style={styles.payBtnSub}>{playProduct.title}</Text> : null}
          <Text style={styles.payBtnNote}>
            In-app purchase on this device — safest option. Google handles the payment; your plan activates
            automatically after the purchase.
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.payBtn, styles.payBtnRazor, payBusy !== 'none' && { opacity: 0.55 }]}
          disabled={payBusy !== 'none'}
          onPress={() => void payViaRazorpay()}
          activeOpacity={0.85}
        >
          {payBusy === 'razorpay' ? <ActivityIndicator color="#fff" /> : null}
          <Text style={styles.payBtnText}>
            {payBusy === 'razorpay' ? 'Opening Razorpay…' : '🪙  Pay with Razorpay'}
          </Text>
          <Text style={styles.payBtnNote}>
            Cards, UPI, wallets and netbanking inside Razorpay's secure checkout. Your plan activates
            automatically after payment.
          </Text>
        </TouchableOpacity>

        {!gp.enabled && !razorReady ? (
          <Text style={styles.noMethod}>
            Online payment is not enabled right now. Admin enables Google Play Billing or Razorpay from the
            Admin dashboard — please check back soon.
          </Text>
        ) : null}
        <Text style={styles.fineprint}>
          Activation is automatic and instant for genuine payments. Each payment id can be used only once.
          Never share payment screens with anyone.
        </Text>
        {tier.tier !== 'free' ? (
          <Text style={styles.renewNote}>
            Renewing the same plan extends from your current expiry — the server adds the new validity on top.
          </Text>
        ) : null}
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

      {/* How payment works */}
      <TouchableOpacity
        style={styles.stepsToggle}
        activeOpacity={0.85}
        onPress={() => setStepsOpen((v) => !v)}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.stepLabelGreen}>HOW PAYMENT WORKS</Text>
          <Text style={styles.stepsToggleSub}>
            {stepsOpen ? 'Tap to hide' : 'Tap to view — under a minute'}
          </Text>
        </View>
        <Text style={styles.stepsChevron}>{stepsOpen ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      {stepsOpen ? (
        <View style={styles.stepsCard}>
          {[
            'Select your plan in section 2 above.',
            'Pick Google Play Billing (in-app, safest) or Razorpay (cards / UPI / wallet).',
            'Complete the payment in the Play or Razorpay sheet.',
            'Your plan activates automatically — the payment id is recorded instantly.',
            'The Active Plan card at the top shows the new expiry and days remaining.',
          ].map((st, i) => (
            <View key={i} style={styles.stepRow}>
              <View style={styles.stepNum}>
                <Text style={styles.stepNumText}>{i + 1}</Text>
              </View>
              <Text style={styles.stepText}>{st}</Text>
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
  payCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1.5, borderColor: '#e2e8f0', padding: 16, gap: 10 },
  payStepTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a', marginTop: 2 },
  methodHint: { fontSize: 12, color: '#475569', fontWeight: '700', lineHeight: 17 },
  payBtn: {
    borderRadius: 16, paddingVertical: 15, paddingHorizontal: 16,
    alignItems: 'center', gap: 4,
  },
  payBtnPlay: { backgroundColor: '#0f172a' },
  payBtnRazor: { backgroundColor: '#075985' },
  payBtnText: { color: '#fff', fontWeight: '900', fontSize: 15 },
  payBtnSub: { color: '#cbd5e1', fontSize: 11.5, fontWeight: '700' },
  payBtnNote: { color: 'rgba(255,255,255,0.75)', fontSize: 11, lineHeight: 15.5, fontWeight: '600', textAlign: 'center' },
  noMethod: { fontSize: 12.5, color: '#b45309', fontWeight: '700', lineHeight: 18 },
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
