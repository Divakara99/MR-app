import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  fetchCommerceSettings,
  formatINR,
} from '@/lib/commerce';
import { colors } from '@/lib/theme';

const FAQ = [
  {
    q: 'When does my plan start?',
    a: 'For UPI/bank, immediately after you tap Payment Done — Activate Plan. For Google Play, immediately after the server verifies the purchase with Google. The expiry date appears on the Payment page and in My Account.',
  },
  {
    q: 'Can I renew before expiry?',
    a: 'Yes. Renewing the same plan extends from your current expiry. If you upgrade, checkout shows the new plan expiry before payment confirmation.',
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

export default function PlansScreen() {
  const [settings, setSettings] = useState<CommerceSettings | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'starter' | 'pro'>('starter');
  const [stepsOpen, setStepsOpen] = useState(false);

  const load = useCallback(async () => {
    setSettings(await fetchCommerceSettings());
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

  const plans = [settings.plans.starter, settings.plans.pro];
  const planIds = ['starter', 'pro'] as const;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* Hero */}
      <View style={styles.hero}>
        <View style={styles.heroTags}>
          <View style={styles.heroTag}>
            <Text style={styles.heroTagText}>PLANS & BENEFITS</Text>
          </View>
          <View style={styles.heroTagGhost}>
            <Text style={styles.heroTagGhostText}>JOB SEEKERS ONLY</Text>
          </View>
          <TouchableOpacity style={styles.heroPayBtn} onPress={() => router.push('/payment')}>
            <Text style={styles.heroPayText}>💳 Payment &amp; My Plan</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.heroTitle}>Choose how fast you want to contact hiring managers.</Text>
        <Text style={styles.heroSub}>
          A plan controls <Text style={styles.bold}>how many hiring contacts open daily</Text> and whether
          you watch ads to reveal them. Free is enough to start. Paid plans save time with direct contact
          access during the full validity.
        </Text>
        <View style={styles.heroStats}>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatLabel}>FREE</Text>
            <Text style={styles.heroStatValue}>3 + 7/day</Text>
          </View>
          <View style={[styles.heroStat, styles.heroStatOn]}>
            <Text style={[styles.heroStatLabel, { color: '#0369a1' }]}>
              {settings.plans.starter.name.toUpperCase()}
            </Text>
            <Text style={[styles.heroStatValue, { color: '#0f172a' }]}>
              {settings.plans.starter.unlimited ? 'Unlimited' : `${settings.plans.starter.dailyLimit}/day`}
            </Text>
          </View>
          <View style={[styles.heroStat, styles.heroStatPro]}>
            <Text style={[styles.heroStatLabel, { color: '#ede9fe' }]}>
              {settings.plans.pro.name.toUpperCase()}
            </Text>
            <Text style={[styles.heroStatValue, { color: '#fff' }]}>
              {settings.plans.pro.unlimited ? 'Unlimited' : `${settings.plans.pro.dailyLimit}/day`}
            </Text>
          </View>
        </View>
      </View>

      {/* Step 1 */}
      <Text style={styles.stepLabel}>STEP 1 — COMPARE THE THREE CARDS</Text>
      <Text style={styles.h2}>Every plan explained in simple words</Text>
      <Text style={styles.p}>
        Check four things on each card: <Text style={styles.bold}>price</Text>,{' '}
        <Text style={styles.bold}>validity</Text>, <Text style={styles.bold}>contacts per day</Text>, and{' '}
        <Text style={styles.bold}>ads</Text>. Prices and benefits are controlled by Admin and update
        automatically when Admin saves new settings.
      </Text>

      {/* Plan cards */}
      <View style={styles.planCards}>
        {/* Free card */}
        <View style={styles.planCard}>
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
            <Text style={styles.planFeat}>• Save vacancies, AI Assistant</Text>
          </View>
          <View style={[styles.planCta, { backgroundColor: '#f1f5f9' }]}>
            <Text style={[styles.planCtaText, { color: '#475569' }]}>Current default</Text>
          </View>
        </View>

        {plans.map((plan, idx) => {
          const id = planIds[idx];
          const pro = id === 'pro';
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
                {selected ? (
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
                  router.push({ pathname: '/payment', params: { plan: id } });
                }}
                style={[styles.planCta, selected && styles.planCtaSelected, !plan.enabled && { backgroundColor: '#e2e8f0' }]}
              >
                <Text style={[styles.planCtaText, selected && { color: '#fff' }, !plan.enabled && { color: '#94a3b8' }]}>
                  {!plan.enabled
                    ? 'Purchase OFF'
                    : selected
                      ? 'Continue to Payment →'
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

      {/* Step 2 — collapsible: tap the header to expand/collapse the 5 steps */}
      <TouchableOpacity
        style={styles.stepsToggle}
        activeOpacity={0.85}
        onPress={() => setStepsOpen((v) => !v)}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.stepLabelGreen}>STEP 2 — PAYMENT IN 5 SIMPLE STEPS</Text>
          <Text style={styles.stepsToggleSub}>
            {stepsOpen ? 'Tap to hide the steps' : 'Tap to view the 5 steps · under a minute'}
          </Text>
        </View>
        <Text style={styles.stepsChevron}>{stepsOpen ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      <Text style={styles.h2}>Pay only after checking the receiver and exact amount</Text>
      {stepsOpen ? (
        <>
          <Text style={styles.p}>
            The Payment page shows your current plan, available methods and payment history. The final
            receiver, amount and new expiry are shown again inside checkout before you confirm.
          </Text>
          <View style={styles.stepsCard}>
            {[
              'Open the Payment page and choose your plan.',
              'Pick a real method: UPI / Payment Link / Bank Transfer (or Google Play inside the app).',
              'Pay the exact amount to the shown receiver.',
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
        </>
      ) : null}
      <TouchableOpacity style={styles.openPayment} onPress={() => router.push('/payment')}>
        <Text style={styles.openPaymentText}>💳 Open Payment Page</Text>
      </TouchableOpacity>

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
  hero: { backgroundColor: '#075985', borderRadius: 22, padding: 16, gap: 10 },
  heroTags: { flexDirection: 'row', gap: 7, flexWrap: 'wrap', alignItems: 'center' },
  heroTag: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  heroTagText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1, color: '#075985' },
  heroTagGhost: { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  heroTagGhostText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1, color: '#e0f2fe' },
  heroPayBtn: { marginLeft: 'auto', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  heroPayText: { fontSize: 11, fontWeight: '900', color: '#075985' },
  heroTitle: { fontSize: 23, fontWeight: '900', color: '#fff', lineHeight: 28 },
  heroSub: { fontSize: 13, color: '#e0f2fe', lineHeight: 19 },
  bold: { fontWeight: '900' },
  heroStats: { flexDirection: 'row', gap: 8 },
  heroStat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 12, padding: 9, alignItems: 'center' },
  heroStatOn: { backgroundColor: '#fff' },
  heroStatPro: { backgroundColor: 'rgba(124,58,237,0.45)' },
  heroStatLabel: { fontSize: 9, fontWeight: '900', letterSpacing: 0.8, color: '#e0f2fe' },
  heroStatValue: { fontSize: 13.5, fontWeight: '900', color: '#fff', marginTop: 2 },
  stepLabel: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#0369a1', marginTop: 8 },
  stepLabelGreen: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#047857', marginTop: 10 },
  stepLabelViolet: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.3, color: '#6d28d9', marginTop: 10 },
  h2: { fontSize: 20, fontWeight: '900', color: '#0f172a', lineHeight: 25 },
  h2Small: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginTop: 3 },
  p: { fontSize: 13, color: '#475569', lineHeight: 19 },
  planCards: { gap: 12 },
  planCard: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1.5, borderColor: '#e2e8f0', padding: 16, gap: 8 },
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
  stepsToggle: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16,
    borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 14, paddingVertical: 12, gap: 10,
  },
  stepsToggleSub: { marginTop: 3, fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  stepsChevron: { fontSize: 18, fontWeight: '900', color: '#16a34a' },
  stepsCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 11 },
  stepRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#047857', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  stepText: { flex: 1, fontSize: 13, color: '#334155', lineHeight: 18.5, fontWeight: '600' },
  openPayment: { backgroundColor: '#059669', borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  openPaymentText: { color: '#fff', fontWeight: '900', fontSize: 14.5 },
  faqGrid: { gap: 10 },
  faqCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 6 },
  faqQ: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  faqA: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
  noteCard: { borderRadius: 16, borderWidth: 1.5, padding: 14, gap: 5 },
  noteTitle: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  noteBody: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
});
