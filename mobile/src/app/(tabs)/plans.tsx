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
import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sheetBottomRoom } from '../../lib/layout';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';

import {
  type CommerceSettings,
  type PaidPlanId,
  fetchCommerceSettings,
  formatINR,
} from '@/lib/commerce';
import { loadTierInfo } from '@/lib/reveal';
import { invalidateAdsCache } from '@/lib/adAccess';
import { fetchPlayProduct, payWithRazorpay, purchaseOnGooglePlay, recordStorePayment } from '@/lib/billing';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { formatDateOnly } from '@/lib/format';

/**
 * Plans & Subscription — compact, modern, mobile-first.
 *
 * Layout contract (28 Dec 2026 redesign):
 *   • sticky header (back · title · help) — `stickyHeaderIndices`, so it never
 *     scrolls away and never floats over a card the way an absolute bar does;
 *   • one "My active plan" card with a real progress bar;
 *   • one card per plan, each carrying its OWN two payment buttons
 *     (Razorpay + Google Play, side by side) — there is no separate payment
 *     section to scroll to, and no absolute corner ribbon that can cover price;
 *   • everything else (comparison, history, how-payment-works, FAQ, notes) is
 *     collapsed inside the "Additional utility" accordion list.
 *
 * Nothing here is decorative in terms of money: prices, validity, features and
 * limits all come from the live `app_settings.commerce` row (Admin → Plans), and
 * both payment handlers still record the TAPPED card's plan id and price.
 */

/**
 * Which method renders as the PRIMARY (left, filled) button.
 *
 * Google Play is the PRIMARY (solid, left) button because these plans are
 * digital goods sold inside the app — Play's payments policy wants Play Billing
 * leading the flow. Razorpay stays on every paid card as the outlined
 * secondary, so UPI / card / netbanking users keep a one-tap path.
 *
 * Everything about emphasis derives from this one constant: button order, which
 * button is filled, and the wording of the section subtitle. 'razorpay' puts
 * the old order back with no layout change.
 */
const PRIMARY_METHOD: 'razorpay' | 'play' = 'play';

/** Local tokens: this screen is lighter than the app's default blue header. */
const UI = {
  bg: '#F4F7FA',
  card: '#FFFFFF',
  line: '#E6ECF3',
  ink: '#0F172A',
  ink2: '#475569',
  ink3: '#7C8A9E',
  brand: '#2563EB',
  brandSoft: '#EEF4FF',
  tealLine: '#A7E3DC',
  green: '#16A34A',
  greenSoft: '#E7F8EE',
  amber: '#B45309',
  amberSoft: '#FEF3C7',
  indigo: '#4F46E5',
  indigoSoft: '#EEF0FE',
  slateSoft: '#F1F5F9',
  razor: '#3395FF',
  razorShadow: '#0C2451',
  play: '#01875F',
} as const;

const FAQ = [
  {
    q: 'Which payment method should I use?',
    a: 'The green Google Play button pays inside Google Play: the invoice, refund and cancellation history stay in your own Play account, and the plan activates automatically. The Razorpay button is there if you prefer UPI, cards, wallets or netbanking. Both activate the same plan at the same price.',
  },
  {
    q: 'Does my plan renew automatically?',
    a: 'No. Both Play plans are prepaid: Google charges once, your plan runs for its full period, and nothing is ever charged again on its own. When the period ends you drop back to the Free plan automatically, and you can buy the next period yourself from this screen — or extend the current one on the Google Play subscription page. Razorpay works the same way: a single payment, no recurring charge.',
  },
  {
    q: 'When does my plan start?',
    a: 'As soon as the payment is confirmed. The new expiry and days-remaining bar in the Active Plan card update immediately after the payment sheet closes.',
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
    a: 'Paid plans remove browsing (banner) and contact-reveal ads. For application safety and sponsorship, Apply Now still shows one sponsored ad on every plan.',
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
type Method = 'razorpay' | 'play';

/** "~₹0.85/day" — floored, so the promise is never better than reality. */
const perDay = (price: number, days: number): string => {
  const v = Number(price) / Math.max(1, Number(days) || 1);
  return String(Math.floor(v * 100) / 100);
};

/* ── brand marks (react-native-svg, the same approach as BookmarkIcon) ────── */

/** Four-colour play mark. A stylised vector, not the binary brand asset. */
function PlayMark({ size = 15, mono }: { size?: number; mono?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Polygon points="3,1.6 12,6.8 3,12" fill={mono ?? '#00A0FF'} />
      <Polygon points="12,6.8 22,12 3,12" fill={mono ?? '#FF3A44'} />
      <Polygon points="22,12 12,17.2 3,12" fill={mono ?? '#FFBC00'} />
      <Polygon points="3,12 12,17.2 3,22.4" fill={mono ?? '#00D95F'} />
    </Svg>
  );
}

function BoltMark({ size = 14, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13.2 2 L4.6 13.4 h5.6 L9 22 l8.6-11.6 h-5.6 z" fill={color} />
    </Svg>
  );
}

/** Blue medical briefcase — the pharma identity of the app. */
function CaseMark({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.4" y="6.8" width="19.2" height="13.4" rx="3.2" fill={UI.brand} />
      <Path
        d="M8.4 6.8 V5.3 a1.8 1.8 0 0 1 1.8-1.8 h3.6 a1.8 1.8 0 0 1 1.8 1.8 v1.5"
        stroke={UI.brand}
        strokeWidth="2"
        fill="none"
      />
      <Path d="M12 10 v7 M8.6 13.5 h6.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

/* ── small building blocks ────────────────────────────────────────────────── */

function Feat({ text }: { text: string }) {
  return (
    <View style={S.featItem}>
      <Text style={S.featTick}>✓</Text>
      <Text style={S.featText}>{text}</Text>
    </View>
  );
}

type PayBtnProps = {
  method: Method;
  /** 'primary' = solid brand fill, 'secondary' = white with a brand outline. */
  role: 'primary' | 'secondary';
  amount: number;
  renew: boolean;
  busy: boolean;
  disabled: boolean;
  note: string;
  onPress: () => void;
};

function PayButton({ method, role, amount, renew, busy, disabled, note, onPress }: PayBtnProps) {
  const isRazor = method === 'razorpay';
  const brand = isRazor ? UI.razor : UI.play;
  const filled = role === 'primary';
  // No separator dot: on a 320dp phone "Google Play · ₹nn" needs ~110px inside a
  // ~100px half-width row and would ellipsize. "Google Play ₹nn" fits with margin,
  // and adjustsFontSizeToFit shrinks instead of truncating on very long amounts.
  const title = `${isRazor ? 'Razorpay' : 'Google Play'} ${formatINR(amount)}`;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      disabled={disabled || busy}
      onPress={onPress}
      style={[
        S.payBtn,
        filled
          ? [S.payBtnFilled, { backgroundColor: brand }, isRazor && S.payBtnNavyShadow]
          : [S.payBtnOutline, { borderColor: brand }],
        (disabled || busy) && S.payBtnDim,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={filled ? '#FFFFFF' : brand} />
      ) : isRazor ? (
        <BoltMark size={12} color={filled ? '#FFFFFF' : UI.razor} />
      ) : (
        <PlayMark size={12} mono={filled ? '#FFFFFF' : undefined} />
      )}
      <View style={{ flex: 1 }}>
        <Text
          style={[S.payTitle, !filled && { color: brand }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
        >
          {busy ? 'Opening…' : title}
        </Text>
        <Text
          style={[S.payNote, !filled && { color: brand, opacity: 0.85 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
        >
          {disabled ? note : shortSub(method, note, renew)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

type AccordionProps = {
  glyph: string;
  tint: string;
  title: string;
  sub: string;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
};

function Accordion({ glyph, tint, title, sub, open, onToggle, children }: AccordionProps) {
  return (
    <View style={S.uCard}>
      <TouchableOpacity activeOpacity={0.75} onPress={onToggle} style={S.uHead}>
        <View style={[S.uIcon, { backgroundColor: tint }]}>
          <Text style={S.uGlyph}>{glyph}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={S.uTitle}>{title}</Text>
          <Text style={S.uSub}>{sub}</Text>
        </View>
        <Text style={S.uChev}>{open ? '⌄' : '›'}</Text>
      </TouchableOpacity>
      {open ? <View style={S.uBody}>{children}</View> : null}
    </View>
  );
}

/**
 * '9,999/day' read as a fake quota. Admin can set the daily limit to 9999 to mean
 * unlimited, so the card says Unlimited whenever the plan is effectively uncapped.
 */
function limitLabel(plan: { unlimited: boolean; dailyLimit: number }): string {
  return plan.unlimited || plan.dailyLimit >= 9999 ? 'Unlimited' : `${plan.dailyLimit}/day`;
}

/**
 * Play's policy wants the billing terms visible BEFORE the user taps pay — and
 * for these products the honest terms are PREPAID, not recurring. The Console
 * base plans read "1 month, prepaid" (starter-prepaid) and "3 months, prepaid"
 * (pro-plan-3m): Google charges once, the plan lasts validityDays, and nothing is
 * charged again automatically. Claiming "auto-renews" here would misstate the
 * subscription terms, which Google treats as seriously as omitting them.
 *
 * Amount and period are derived from the settings row, so an Admin edit updates
 * this line too. No money value is ever written into this file.
 */
function prepaidTerms(plan: { price: number; validityDays: number }): string {
  return `Prepaid: ${formatINR(plan.price)} covers ${
    plan.validityDays
  } days and is never charged again automatically. Buy the next period yourself, or extend it in Google Play › Subscriptions.`;
}

/**
 * Sub-line copy, kept short enough never to ellipsize inside a half-width button:
 * 'Pay Now · In-app purchase' needs ~118px where only ~100px exists.
 */
function shortSub(method: Method, note: string, renew: boolean): string {
  if (renew) return method === 'play' ? 'Renew in-app' : `Renew · ${note}`;
  return method === 'play' ? note : `Pay · ${note}`;
}

/* ── screen ───────────────────────────────────────────────────────────────── */

export default function PlansScreen() {
  const selectedPlanRef = useRef<PaidPlanId>('starter');
  // Only the bottom inset belongs to this screen: the tab layout's SafeAreaView
  // already applies edges={['top']}, so using insets.top here would double the gap.
  const insets = useSafeAreaInsets();
  const [settings, setSettings] = useState<CommerceSettings | null>(null);
  const [tier, setTier] = useState<Awaited<ReturnType<typeof loadTierInfo>> | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>('starter');
  const [compareOpen, setCompareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [paying, setPaying] = useState<{ method: Method; plan: PaidPlanId } | null>(null);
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
      <View style={S.screen}>
        <ActivityIndicator color={UI.brand} style={{ marginTop: 60 }} />
      </View>
    );
  }

  const payment = settings.payment;
  const gp = payment.googlePlay;
  const razorReady = payment.razorpay.enabled && Boolean(payment.razorpay.keyId.trim());

  // ── active plan card data ────────────────────────────────────────────────
  const activePaid =
    tier.tier !== 'free' && tier.activeUntil && new Date(tier.activeUntil) > new Date();
  const daysLeft = tier.activeUntil
    ? Math.max(0, Math.ceil((new Date(tier.activeUntil).getTime() - Date.now()) / 86400000))
    : 0;
  const activeCfg = activePaid ? settings.plans[tier.tier as 'starter' | 'pro'] : null;
  const activeTotal = Math.max(1, activeCfg?.validityDays ?? 30);
  const activePct = Math.max(0, Math.min(100, Math.round((daysLeft / activeTotal) * 100)));
  const activeBadge = activePaid
    ? { label: '✓ ACTIVE', bg: UI.greenSoft, fg: '#15803D' }
    : tier.tier !== 'free'
      ? { label: 'EXPIRED', bg: '#FEE2E2', fg: '#B91C1C' }
      : { label: 'FREE', bg: UI.slateSoft, fg: '#334155' };
  const activePlanName = tier.tier === 'free' ? 'Free' : settings.plans[tier.tier].name;

  const ensureProfile = (): boolean => {
    if (profile?.mobile && profile.name) return true;
    Alert.alert(
      'Registration required',
      'Your account needs your name and 10-digit mobile number before a plan can activate. Please sign out, register again with your mobile, or contact support.',
    );
    return false;
  };

  const skuForPlan = (planId: PaidPlanId) =>
    planId === 'pro' ? gp.proSubscriptionId : gp.starterSubscriptionId;

  // Each plan card owns its own Pay buttons, so every helper takes the plan id
  // explicitly instead of reading `selectedPlan` — that state would still be the
  // previous plan inside the same tap.
  const finalizePurchase = async (
    planId: PaidPlanId,
    method: 'Google Play' | 'Razorpay',
    reference: string,
  ): Promise<boolean> => {
    const cfg = settings.plans[planId];
    const result = await recordStorePayment({
      role: 'seeker',
      name: profile?.name ?? '',
      mobile: profile?.mobile ?? '',
      email: profile?.email ?? '',
      plan: planId,
      amountInr: cfg.price,
      method,
      reference,
    });
    if (!result.ok) {
      Alert.alert('Purchase not recorded', result.message ?? 'Please try again.');
      return false;
    }
    // Ads are part of the Free plan's trade-off: drop the cached tier so the
    // banner disappears on the next screen instead of after its 5-minute TTL.
    invalidateAdsCache();
    await load();
    Alert.alert(
      'Plan activated ✅',
      `${cfg.name} is active. Payment ${method}: ${reference}. Banner ads and ad unlocks are now off.`,
    );
    return true;
  };

  const payViaGooglePlay = async (planId: PaidPlanId) => {
    if (!ensureProfile()) return;
    const sku = skuForPlan(planId);
    if (!gp.enabled || !sku) {
      Alert.alert('Google Play Billing is OFF', 'Admin has not enabled Play Billing yet — use Razorpay.');
      return;
    }
    setSelectedPlan(planId);
    setPaying({ method: 'play', plan: planId });
    try {
      // Pre-flight the SKU. If Play cannot even see the product, the purchase sheet
      // can only fail — and the failure you get is Google's own generic dialog
      // ("This version of the application is not configured for billing through
      // Google Play"), which tells a tester nothing actionable. There are exactly
      // three causes, so name all three before starting a doomed flow.
      const product = await fetchPlayProduct(sku);
      if (!product) {
        Alert.alert(
          'Google Play cannot sell this plan yet',
          `Play did not return the product "${sku}". That only happens for one of these reasons:\n\n` +
            '\u2022 this build was installed outside Google Play (side-loaded). Play only bills apps that it installed itself.\n' +
            '\u2022 your Google account has not accepted the closed-testing opt-in link.\n' +
            '\u2022 the plan was not ticked under "Products included" on the release, or that release is not rolled out yet.\n\n' +
            'Install this version from the Play testing link (or tick the product and roll out again). No money was taken.',
        );
        return;
      }
      const { status, reference } = await purchaseOnGooglePlay(sku);
      if (status === 'completed' && reference) await finalizePurchase(planId, 'Google Play', reference);
      else if (status === 'cancelled') Alert.alert('Purchase cancelled', 'No payment was made.');
      else if (status === 'unavailable') {
        Alert.alert(
          'Play Billing unavailable',
          'Google Play Billing could not start here. Update the app from the Play Store and try again, or use Razorpay.',
        );
      } else {
        Alert.alert(
          'Purchase failed',
          `Google Play could not complete the purchase of "${sku}". Nothing was charged — if the Play sheet never opened, the plan is probably not ticked under "Products included" on this release. Tap Help (top right) and raise a ticket if it keeps failing.`,
        );
      }
    } finally {
      setPaying(null);
    }
  };

  const payViaRazorpay = async (planId: PaidPlanId) => {
    if (!ensureProfile()) return;
    const cfg = settings.plans[planId];
    if (!razorReady) {
      // The key and the ON switch are two separate admin settings: a saved key with
      // the switch still off leaves the button dead and the old wording blamed the
      // key, so name whichever piece is actually missing.
      Alert.alert(
        'Razorpay is not ready',
        payment.razorpay.keyId.trim() && !payment.razorpay.enabled
          ? 'A Razorpay key IS saved, but the "Razorpay ON" switch is off, so checkout cannot start. The Admin must turn that switch on in Admin → Payment Settings and tap Save.'
          : 'The Admin has not saved a Razorpay Key ID yet. Use Google Play Billing instead.',
      );
      return;
    }
    setSelectedPlan(planId);
    setPaying({ method: 'razorpay', plan: planId });
    try {
      const { status, reference, detail } = await payWithRazorpay({
        keyId: payment.razorpay.keyId.trim(),
        amountInr: cfg.price,
        planName: cfg.name,
        buyerName: profile?.name,
        buyerEmail: profile?.email,
        buyerMobile: profile?.mobile ? `+91${profile.mobile}` : '',
      });
      if (status === 'completed' && reference) await finalizePurchase(planId, 'Razorpay', reference);
      else if (status === 'cancelled') Alert.alert('Payment cancelled', 'No payment was made.');
      else if (status === 'unavailable') {
        Alert.alert(
          'Razorpay unavailable',
          `Razorpay checkout cannot run in this build${detail ? `: ${detail}` : ''}. Use Google Play Billing and tell the Admin from Help (top right).`,
        );
      } else {
        // Razorpay returns the real reason (bad key, amount, gateway, network) — it
        // used to be thrown away, which made every failure look identical.
        Alert.alert(
          'Payment failed',
          detail ? `Razorpay said: ${detail}\n\nNo payment was made.` : 'Razorpay could not complete the payment. No payment was made.',
        );
      }
    } finally {
      setPaying(null);
    }
  };

  const openHelp = () => {
    Alert.alert('Need help with a plan or payment?',
      'Raise a support ticket and the Admin (M Divakar Reddy) replies inside the app. Payment problems get fixed the same day.',
      [
        { text: 'Raise a ticket', onPress: () => router.push('/legal?tab=support') },
        { text: 'Payment history', onPress: () => setHistoryOpen(true) },
        { text: 'Cancel', style: 'cancel' },
      ]);
  };

  const busy = paying !== null;
  const isBusy = (method: Method, planId: PaidPlanId) =>
    paying?.method === method && paying?.plan === planId;
  const methodOrder: Method[] = PRIMARY_METHOD === 'razorpay' ? ['razorpay', 'play'] : ['play', 'razorpay'];

  return (
    <ScrollView
      style={S.screen}
      contentContainerStyle={[S.body, { paddingBottom: sheetBottomRoom(insets.bottom, 20) }]}
      stickyHeaderIndices={[0]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          colors={[UI.brand]}
          tintColor={UI.brand}
        />
      }
    >
      {/* ── 1 · STICKY HEADER ─────────────────────────────────────────────── */}
      <View style={S.header}>
        {router.canGoBack() ? (
          <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={S.headerBtn}>
            <Text style={S.headerGlyph}>‹</Text>
          </TouchableOpacity>
        ) : (
          <View style={S.headerBtn} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={S.headerTitle}>Plans &amp; Subscription</Text>
          <View style={S.headerSubRow}>
            <CaseMark />
            <Text style={S.headerSub}>Pharma Jobs Sales</Text>
          </View>
        </View>
        <TouchableOpacity onPress={openHelp} hitSlop={12} style={[S.headerBtn, S.headerBtnHelp]}>
          <Text style={S.headerHelp}>Help</Text>
        </TouchableOpacity>
      </View>

      {/* ── 2 · MY ACTIVE PLAN ────────────────────────────────────────────── */}
      <View style={S.activeCard}>
        <View style={S.activeTop}>
          <View style={{ flex: 1 }}>
            <Text style={S.eyebrow}>MY ACTIVE PLAN</Text>
            <Text style={S.activeName}>{activePlanName} Plan</Text>
          </View>
          <View style={[S.pill, { backgroundColor: activeBadge.bg }]}>
            <Text style={[S.pillText, { color: activeBadge.fg }]}>{activeBadge.label}</Text>
          </View>
        </View>

        {activePaid ? (
          <>
            <Text style={S.activeMeta}>
              Valid till {formatDateOnly(tier.activeUntil as string)}
              {'  •  '}
              <Text style={S.activeDays}>{daysLeft} day{daysLeft === 1 ? '' : 's'} remaining</Text>
            </Text>
            <View style={S.barTrack}>
              <View style={[S.barFill, { width: `${activePct}%` }]} />
            </View>
            <Text style={S.activeCheck}>
              <Text style={S.tick}>✓ </Text>
              {activeCfg?.unlimited ? 'Unlimited' : `${activeCfg?.dailyLimit ?? 0}/day`} direct hiring
              contacts • No browse/reveal ads
            </Text>
            <Text style={S.activeFoot}>
              Paid benefits stop at the exact expiry time and Free activates automatically.
            </Text>
          </>
        ) : (
          <>
            <Text style={S.activeMeta}>
              No paid plan running{tier.tier !== 'free' ? ` — ${activePlanName} expired` : ''}
            </Text>
            <View style={S.barTrack}>
              <View style={[S.barFill, S.barFillIdle, { width: '100%' }]} />
            </View>
            <Text style={S.activeCheck}>
              <Text style={S.tick}>✓ </Text>3 full-contact unlocks daily • 7 extra reveal jobs daily
            </Text>
            <Text style={S.activeFoot}>
              Pick a plan below — activation is instant and the new expiry appears here.
            </Text>
          </>
        )}
      </View>

      {/* ── 3 · CHOOSE A PLAN ─────────────────────────────────────────────── */}
      <View style={S.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={S.sectionTitle}>Choose a Plan</Text>
          <Text style={S.sectionSub}>
            Pay securely via{' '}
            {PRIMARY_METHOD === 'play' ? 'Google Play or Razorpay' : 'Razorpay or Google Play'}
          </Text>
        </View>
        <Text style={S.sectionCount}>{Object.keys(settings.plans).length + 1} options</Text>
      </View>

      {/* Free */}
      <View style={[S.card, S.freeCard]}>
        <View style={S.strip}>
          <View style={[S.pill, S.pillSlate]}>
            <Text style={[S.pillText, { color: '#334155' }]}>FREE</Text>
          </View>
          <View style={{ flex: 1 }} />
          {tier.tier === 'free' ? (
            <View style={[S.pill, S.pillGreen]}>
              <Text style={[S.pillText, { color: '#15803D' }]}>✓ CURRENT</Text>
            </View>
          ) : null}
        </View>
        <View style={S.planHead}>
          <View style={{ flex: 1 }}>
            <Text style={S.planName}>Free Plan</Text>
            <Text style={S.planPerDay}>default plan, no payment</Text>
          </View>
          <View style={S.priceBox}>
            <Text style={S.planPrice}>₹0</Text>
            <Text style={S.planValidity}>always free</Text>
          </View>
        </View>
        <View style={S.featGrid}>
          <Feat text="3 full-contact unlocks daily" />
          <Feat text="7 extra sponsored-reveal jobs daily" />
          <Feat text="Banner ads while browsing vacancies" />
          <Feat text="Apply Now shows 1 sponsored ad" />
          <Feat text="Save vacancies & track applied jobs" />
        </View>
        <View style={S.freeBtn}>
          <Text style={S.freeBtnText}>
            {tier.tier === 'free' ? '✓ Your current plan' : 'Default after expiry'}
          </Text>
        </View>
      </View>

      {(['starter', 'pro'] as PaidPlanId[]).map((id) => {
        const plan = settings.plans[id];
        const pro = id === 'pro';
        const isCurrent = tier.tier === id && Boolean(activePaid);
        const playOn = gp.enabled && Boolean(skuForPlan(id));
        const stripe = pro ? UI.indigo : '#0284C7';
        return (
          /* The card is a plain View: wrapping it in a TouchableOpacity would
             compete with the two payment buttons for the touch responder. */
          <View
            key={id}
            style={[S.card, pro ? S.proCard : S.starterCard, isCurrent && S.cardCurrent]}
          >
            {/* Slim in-card strip — badges never overlay the price. */}
            <View style={S.strip}>
              <View style={[S.pill, { backgroundColor: pro ? UI.indigoSoft : UI.brandSoft }]}>
                <Text style={[S.pillText, { color: stripe }]}>{pro ? 'PRO' : 'STARTER'}</Text>
              </View>
              {isCurrent ? (
                <View style={[S.pill, S.pillGreen]}>
                  <Text style={[S.pillText, { color: '#15803D' }]}>✓ CURRENT</Text>
                </View>
              ) : null}
              <View style={{ flex: 1 }} />
              <View style={[S.pill, pro ? S.pillIndigo : S.pillAmber]}>
                <Text style={[S.pillText, { color: pro ? '#3730A3' : UI.amber }]}>
                  {pro ? 'BEST VALUE' : 'MOST POPULAR'}
                </Text>
              </View>
            </View>

            <View style={S.planHead}>
              <View style={{ flex: 1 }}>
                <Text style={S.planName}>{plan.name} Plan</Text>
                <Text style={S.planPerDay}>~₹{perDay(plan.price, plan.validityDays)}/day</Text>
              </View>
              <View style={S.priceBox}>
                <Text style={S.planPrice}>{formatINR(plan.price)}</Text>
                <Text style={S.planValidity}>for {plan.validityDays} days</Text>
              </View>
            </View>

            <View style={S.featGrid}>
              <Feat text={`${limitLabel(plan)} direct hiring contacts`} />
              {plan.features.slice(0, 5).map((f) => (
                <Feat key={f} text={f} />
              ))}
            </View>

            {plan.enabled ? (
              <View style={S.payRow}>
                {methodOrder.map((method, index) => {
                  const available = method === 'razorpay' ? razorReady : playOn;
                  const note =
                    method === 'razorpay'
                      ? available
                        ? 'UPI / Card'
                        : 'Razorpay OFF'
                      : available
                        ? 'In-app purchase'
                        : 'Play Billing OFF';
                  return (
                    <PayButton
                      key={method}
                      method={method}
                      role={index === 0 ? 'primary' : 'secondary'}
                      amount={plan.price}
                      renew={isCurrent}
                      busy={isBusy(method, id)}
                      disabled={!available || busy}
                      note={note}
                      onPress={() =>
                        method === 'razorpay' ? void payViaRazorpay(id) : void payViaGooglePlay(id)
                      }
                    />
                  );
                })}
              </View>
            ) : (
              <View style={S.offBtn}>
                <Text style={S.offBtnText}>Purchase OFF — contact Admin</Text>
              </View>
            )}

            {plan.enabled && playOn ? (
              <Text style={S.termsNote}>{prepaidTerms(plan)}</Text>
            ) : null}

            {plan.enabled && playOn && id === selectedPlan && playProduct?.displayPrice ? (
              <Text style={S.playNote}>
                {playProduct.displayPrice} shown by Google for {plan.validityDays} days · activates
                instantly
              </Text>
            ) : null}
          </View>
        );
      })}

      {/* ── 4 · ADDITIONAL UTILITY ────────────────────────────────────────── */}
      <Text style={S.eyebrowBlock}>ADDITIONAL UTILITY</Text>

      <Accordion
        glyph="📊"
        tint={UI.brandSoft}
        title="Quick Comparison"
        sub={`Free vs ${settings.plans.starter.name} vs ${settings.plans.pro.name} • tap to compare`}
        open={compareOpen}
        onToggle={() => setCompareOpen((v) => !v)}
      >
        {[
          { label: 'Price', values: ['₹0', formatINR(settings.plans.starter.price), formatINR(settings.plans.pro.price)] },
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
          { label: 'Payment', values: ['Not needed', 'Razorpay · Google Play', 'Razorpay · Google Play'] },
          { label: 'Best for', values: ['Trying the app', 'Regular daily applications', 'Serious daily job hunting'] },
        ].map((row) => (
          <View key={row.label} style={S.tableRow}>
            <Text style={S.tableLabel}>{row.label}</Text>
            {row.values.map((v, i) => (
              <Text key={i} style={S.tableValue}>
                {v}
              </Text>
            ))}
          </View>
        ))}
      </Accordion>

      <Accordion
        glyph="🧾"
        tint={UI.greenSoft}
        title="Payment History"
        sub={
          purchases.length === 0
            ? 'No completed payments yet • tap to view'
            : `${purchases.length} completed payment${purchases.length === 1 ? '' : 's'} • tap to view`
        }
        open={historyOpen}
        onToggle={() => setHistoryOpen((v) => !v)}
      >
        {purchases.length === 0 ? (
          <Text style={S.muted}>
            No payments yet. Your Starter and Pro payments will be listed here with transaction IDs
            and expiry dates.
          </Text>
        ) : (
          purchases.map((p) => (
            <View key={p.id} style={S.histRow}>
              <View style={{ flex: 1 }}>
                <Text style={S.histPlan}>
                  {p.plan === 'pro' ? 'Pro' : 'Starter'} • {formatINR(Number(p.amount_inr) || 0)} • {p.method}
                </Text>
                <Text style={S.histMeta}>
                  {p.transaction_id} • {formatDateOnly(p.purchased_at as string)}
                  {p.expires_at ? ` → till ${formatDateOnly(p.expires_at as string)}` : ''}
                </Text>
              </View>
              <View
                style={[
                  S.pill,
                  {
                    backgroundColor:
                      p.status === 'paid' ? UI.greenSoft : p.status === 'pending' ? UI.amberSoft : '#FEE2E2',
                  },
                ]}
              >
                <Text
                  style={[
                    S.pillText,
                    {
                      color:
                        p.status === 'paid' ? '#15803D' : p.status === 'pending' ? UI.amber : '#B91C1C',
                    },
                  ]}
                >
                  {(p.status ?? '').toUpperCase()}
                </Text>
              </View>
            </View>
          ))
        )}
      </Accordion>

      <Accordion
        glyph="🛡️"
        tint={UI.brandSoft}
        title="How Payment Works"
        sub={stepsOpen ? 'Tap to hide' : 'Tap to view — under a minute'}
        open={stepsOpen}
        onToggle={() => setStepsOpen((v) => !v)}
      >
        {[
          'Use the payment button inside the plan card you want — Google Play or Razorpay.',
          'Google Play opens the Play purchase sheet; Razorpay opens UPI / card / netbanking.',
          'Complete the payment in that sheet. Nothing is charged twice.',
          'Your plan activates automatically — the payment id is recorded instantly.',
          'The Active Plan card at the top shows the new expiry and the days-remaining bar.',
          'Activation is automatic and instant for genuine payments. Each payment id can be used only once — never share payment screens with anyone.',
          tier.tier !== 'free'
            ? 'Renewing the same plan extends from your current expiry — the server adds the new validity on top.'
            : 'You are on Free; a paid plan starts as soon as the payment is recorded.',
        ].map((st, i) => (
          <View key={i} style={S.stepRow}>
            <View style={S.stepNum}>
              <Text style={S.stepNumText}>{i + 1}</Text>
            </View>
            <Text style={S.stepText}>{st}</Text>
          </View>
        ))}
      </Accordion>

      <Accordion
        glyph="💬"
        tint={UI.indigoSoft}
        title="Common Questions"
        sub="Plan and payment doubts — clear answers"
        open={faqOpen}
        onToggle={() => setFaqOpen((v) => !v)}
      >
        {FAQ.map((item) => (
          <View key={item.q} style={S.faqItem}>
            <Text style={S.faqQ}>{item.q}</Text>
            <Text style={S.faqA}>{item.a}</Text>
          </View>
        ))}
      </Accordion>

      <Accordion
        glyph="✅"
        tint={UI.greenSoft}
        title="Good to Know"
        sub="Contact protection & vacancy verification"
        open={notesOpen}
        onToggle={() => setNotesOpen((v) => !v)}
      >
        <View style={S.note}>
          <Text style={S.noteTitle}>Why are contacts protected?</Text>
          <Text style={S.noteBody}>
            Masking helps reduce spam calls. Free users unlock with ads; paid users open contacts
            directly within their plan limit.
          </Text>
        </View>
        <View style={S.note}>
          <Text style={S.noteTitle}>Founder-verified vacancies</Text>
          <Text style={S.noteBody}>
            Member-submitted vacancies go live only after Admin approval by App Founder{' '}
            <Text style={S.bold}>M Divakar Reddy</Text>.
          </Text>
        </View>
      </Accordion>

      <Text style={S.fine}>
        Prices, validity and benefits are set by Admin and update here automatically. Cancel or
        refund a Google Play purchase any time from play.google.com/subscriptions.
      </Text>
      <View style={{ height: 36 }} />
    </ScrollView>
  );
}

const S = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UI.bg },
  body: { padding: 12, paddingTop: 0, gap: 10 },

  /* header */
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: UI.bg,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DDE5EE',
  },
  headerBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: UI.card,
    borderWidth: 1,
    borderColor: UI.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBtnHelp: { borderColor: '#CFE0FF', backgroundColor: UI.brandSoft, width: 58 },
  headerGlyph: { fontSize: 20, fontWeight: '900', color: UI.ink, marginTop: -3 },
  headerHelp: { fontSize: 12.5, fontWeight: '900', color: UI.brand, letterSpacing: 0.2 },
  headerTitle: { fontSize: 17.5, fontWeight: '900', color: UI.ink, letterSpacing: -0.2 },
  headerSubRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  headerSub: { fontSize: 11.5, fontWeight: '800', color: UI.brand },

  /* shared card */
  card: {
    backgroundColor: UI.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: UI.line,
    padding: 13,
    gap: 9,
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },

  /* active plan */
  activeCard: {
    backgroundColor: '#F6FEFC',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: UI.tealLine,
    padding: 13,
    gap: 8,
  },
  activeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  eyebrow: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1.2, color: '#0F766E' },
  eyebrowBlock: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 1.3,
    color: UI.ink3,
    marginTop: 6,
    marginLeft: 2,
  },
  activeName: { fontSize: 19, fontWeight: '900', color: UI.ink, marginTop: 2 },
  activeMeta: { fontSize: 12.5, fontWeight: '700', color: UI.ink2 },
  activeDays: { color: UI.green, fontWeight: '900' },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#E7EEF6',
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: UI.green },
  barFillIdle: { backgroundColor: '#CBD5E1' },
  activeCheck: { fontSize: 12.5, color: UI.ink2, fontWeight: '700', lineHeight: 17 },
  tick: { color: UI.green, fontWeight: '900' },
  activeFoot: { fontSize: 11, color: UI.ink3, lineHeight: 15.5, fontWeight: '600' },

  /* section head */
  sectionHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 4 },
  sectionTitle: { fontSize: 15.5, fontWeight: '900', color: UI.ink },
  sectionSub: { fontSize: 11.5, fontWeight: '700', color: UI.ink3, marginTop: 1 },
  sectionCount: { fontSize: 10.5, fontWeight: '900', color: UI.brand },

  /* pills + strips */
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3.5 },
  pillText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  pillSlate: { backgroundColor: UI.slateSoft },
  pillGreen: { backgroundColor: UI.greenSoft },
  pillAmber: { backgroundColor: UI.amberSoft },
  pillIndigo: { backgroundColor: UI.indigoSoft },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    marginBottom: -2,
  },

  /* plan head split */
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planName: { fontSize: 16, fontWeight: '900', color: UI.ink },
  planPerDay: { fontSize: 11, fontWeight: '800', color: UI.green, marginTop: 2 },
  priceBox: { alignItems: 'flex-end' },
  planPrice: { fontSize: 22, fontWeight: '900', color: UI.ink, letterSpacing: -0.5 },
  planValidity: { fontSize: 10.5, fontWeight: '700', color: UI.ink3, marginTop: -1 },

  /* 2-column checklist */
  featGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 1 },
  featItem: {
    width: '50%',
    flexDirection: 'row',
    gap: 5,
    paddingRight: 6,
    paddingVertical: 2.5,
    alignItems: 'flex-start',
  },
  featTick: { color: UI.green, fontWeight: '900', fontSize: 11.5, lineHeight: 15 },
  featText: { flex: 1, fontSize: 11, color: UI.ink2, lineHeight: 15, fontWeight: '700' },

  /* payment buttons */
  payRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  payBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 12,
    // Tight by design: two buttons share one row even on a 320dp phone, and
    // tools/smoke asserts the label still fits at that width.
    paddingHorizontal: 6,
    paddingVertical: 9,
  },
  payBtnFilled: {
    shadowColor: '#0B2545',
    shadowOpacity: 0.24,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  payBtnNavyShadow: { shadowColor: UI.razorShadow, shadowOpacity: 0.28 },
  payBtnOutline: { backgroundColor: UI.card, borderWidth: 1 },
  payBtnDim: { opacity: 0.55 },
  payTitle: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900', letterSpacing: -0.2 },
  payNote: { color: 'rgba(255,255,255,0.9)', fontSize: 9.5, fontWeight: '700', marginTop: 1 },
  playNote: { fontSize: 10, color: UI.ink3, fontWeight: '700', lineHeight: 14 },
  termsNote: { fontSize: 9.5, color: '#64748B', fontWeight: '700', lineHeight: 13 },
  freeCard: { borderColor: '#E2E8F0' },
  starterCard: { borderColor: '#BFE3F2' },
  proCard: { borderColor: '#DCDFFB' },
  cardCurrent: { borderColor: UI.tealLine, borderWidth: 1.5 },
  freeBtn: {
    backgroundColor: UI.slateSoft,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  freeBtnText: { color: '#64748B', fontSize: 12.5, fontWeight: '800' },
  offBtn: { backgroundColor: UI.slateSoft, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  offBtnText: { color: '#94A3B8', fontSize: 12.5, fontWeight: '800' },

  /* utility accordions */
  uCard: {
    backgroundColor: UI.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: UI.line,
    overflow: 'hidden',
  },
  uHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11 },
  uIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  uGlyph: { fontSize: 14 },
  uTitle: { fontSize: 13.5, fontWeight: '900', color: UI.ink },
  uSub: { fontSize: 10.5, fontWeight: '700', color: UI.ink3, marginTop: 1 },
  uChev: { fontSize: 17, fontWeight: '900', color: UI.brand },
  uBody: { paddingHorizontal: 12, paddingBottom: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI.line, paddingTop: 10 },

  /* inside accordions */
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.line,
    paddingVertical: 7,
    gap: 5,
  },
  tableLabel: { flex: 1.15, fontSize: 10, fontWeight: '900', color: UI.ink3, textTransform: 'uppercase' },
  tableValue: { flex: 1, fontSize: 11, fontWeight: '700', color: UI.ink },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.line,
  },
  histPlan: { fontSize: 12.5, fontWeight: '900', color: UI.ink },
  histMeta: { fontSize: 10.5, color: UI.ink3, fontWeight: '700', marginTop: 1 },
  stepRow: { flexDirection: 'row', gap: 9, alignItems: 'flex-start' },
  stepNum: {
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: UI.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  stepText: { flex: 1, fontSize: 12, color: UI.ink2, lineHeight: 17, fontWeight: '600' },
  faqItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.line,
    paddingBottom: 8,
    gap: 3,
  },
  faqQ: { fontSize: 12.5, fontWeight: '900', color: UI.ink },
  faqA: { fontSize: 11.5, color: UI.ink2, lineHeight: 16.5 },
  note: { backgroundColor: UI.bg, borderRadius: 12, padding: 11, gap: 4 },
  noteTitle: { fontSize: 12.5, fontWeight: '900', color: UI.ink },
  noteBody: { fontSize: 11.5, color: UI.ink2, lineHeight: 16.5 },
  muted: { fontSize: 12, color: UI.ink3, fontWeight: '700', lineHeight: 17 },
  bold: { fontWeight: '900' },
  fine: { fontSize: 10.5, color: UI.ink3, lineHeight: 15, fontWeight: '600', paddingHorizontal: 2 },
});
