import { AD_UNIT_RE, applyAdMobConfig, EMPTY_ADMOB_UNITS, rememberAdUnits, type AdMobUnitConfig } from '@/lib/adUnits';
import { supabase } from '@/lib/supabase';

/** Commerce (plans + payment receiving) settings — ported from the website. */

export type PaidPlanId = 'starter' | 'pro';

export type PaidPlanConfig = {
  name: string;
  price: number;
  validityDays: number;
  dailyLimit: number;
  unlimited: boolean;
  enabled: boolean;
  popular: boolean;
  features: string[];
};

export type GooglePlayBillingSettings = {
  enabled: boolean;
  packageName: string;
  starterSubscriptionId: string;
  starterOneTimeId: string;
  proSubscriptionId: string;
  proOneTimeId: string;
};

export type RazorpaySettings = {
  enabled: boolean;
  keyId: string;
};

/**
 * AdMob unit ids, editable without a build. '' means "use the id compiled into the app".
 * They MUST be units listed under "Ad unit serving type → Standard": a Partner-bidding unit
 * cannot be requested by your own SDK (Google answers error-code-invalid-request).
 */
export type AdMobSettings = AdMobUnitConfig;

export type PaymentReceivingSettings = {
  receiverName: string;
  instructions: string;
  googlePlay: GooglePlayBillingSettings;
  /** In-app payments: Razorpay checkout + Google Play Billing ONLY. */
  razorpay: RazorpaySettings;
  /** Ad unit ids used by <BannerAd /> and the rewarded / interstitial calls. */
  admob: AdMobSettings;
  /** @deprecated UPI is no longer offered in the app (kept for legacy data). */
  upiId: string;
  upiEnabled: boolean;
  qrImageUrl: string;
  /** @deprecated Payment links are no longer offered in the app. */
  paymentLink: string;
  paymentLinkEnabled: boolean;
  /** @deprecated Bank transfer is no longer offered in the app. */
  bankDetails: string;
  bankEnabled: boolean;
};

export type CommerceSettings = {
  plans: Record<PaidPlanId, PaidPlanConfig>;
  payment: PaymentReceivingSettings;
  updatedAt?: string;
};

/*
 * Fallback only. The live prices, validity and limits always come from the
 * app_settings 'commerce' row (Admin → Plans), which today reads
 * Starter ₹30 / 30 days and Pro ₹77 / 90 days. Keep these numbers equal to that
 * row: tools/smoke asserts the TypeScript default and the SQL fallbacks in
 * supabase/schema.sql agree, because public.record_app_purchase rejects a payment
 * whose amount does not match the price it resolves — a stale fallback here or
 * there turns a real ₹77 purchase into a silent rejection.
 */
export const DEFAULT_COMMERCE_SETTINGS: CommerceSettings = {
  plans: {
    starter: {
      name: 'Starter',
      price: 30,
      validityDays: 30,
      dailyLimit: 15,
      unlimited: false,
      enabled: true,
      popular: true,
      features: [
        'Hiring phone number and email open directly',
        'No ads while browsing vacancies',
        'No ads to reveal contacts within your daily limit',
        'Call and WhatsApp buttons where the hiring contact is available',
        'Apply Now still shows one sponsored ad',
      ],
    },
    pro: {
      name: 'Pro',
      price: 77,
      validityDays: 90,
      dailyLimit: 9999,
      unlimited: true,
      enabled: true,
      popular: false,
      features: [
        'Hiring phone number and email open directly',
        'No ads while browsing vacancies',
        'No ads to reveal hiring contacts',
        'Best choice for urgent and heavy daily job search',
        'Apply Now still shows one sponsored ad',
      ],
    },
  },
  payment: {
    receiverName: 'M Divakar Reddy',
    upiId: '',
    upiEnabled: false,
    qrImageUrl: '',
    paymentLink: '',
    paymentLinkEnabled: false,
    bankDetails: '',
    bankEnabled: false,
    instructions:
      'Pay the exact plan amount using the Admin payment source shown here. After payment, enter the UPI/UTR/transaction reference and tap Payment Done — Activate Plan.',
    googlePlay: {
      enabled: false,
      packageName: '',
      starterSubscriptionId: 'starter_monthly',
      starterOneTimeId: 'starter_30_days',
      proSubscriptionId: 'pro_monthly',
      proOneTimeId: 'pro_30_days',
    },
    admob: { ...EMPTY_ADMOB_UNITS },
    razorpay: {
      enabled: false,
      keyId: '',
    },
  },
};

const asSettingsRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const settingsString = (value: unknown, fallback: string, maxLength: number) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback;

const settingsBoolean = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback;

const settingsNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
};

const normalizePaidPlanConfig = (value: unknown, fallback: PaidPlanConfig): PaidPlanConfig => {
  const source = asSettingsRecord(value);
  const unlimited = settingsBoolean(source.unlimited, fallback.unlimited);
  const features = Array.isArray(source.features)
    ? source.features
        .map((item) => String(item).trim())
        .filter(Boolean)
        .slice(0, 12)
        .map((item) => item.slice(0, 160))
    : fallback.features;
  return {
    name: settingsString(source.name, fallback.name, 40) || fallback.name,
    price: settingsNumber(source.price, fallback.price, 1, 100000),
    validityDays: settingsNumber(source.validityDays, fallback.validityDays, 1, 3650),
    dailyLimit: unlimited ? 9999 : settingsNumber(source.dailyLimit, fallback.dailyLimit, 1, 10000),
    unlimited,
    enabled: settingsBoolean(source.enabled, fallback.enabled),
    popular: settingsBoolean(source.popular, fallback.popular),
    features: features.length > 0 ? features : fallback.features,
  };
};

export const normalizeCommerceSettings = (value: unknown): CommerceSettings => {
  const source = asSettingsRecord(value);
  const plans = asSettingsRecord(source.plans);
  const payment = asSettingsRecord(source.payment);
  const googlePlay = asSettingsRecord(payment.googlePlay);
  const starter = normalizePaidPlanConfig(plans.starter, DEFAULT_COMMERCE_SETTINGS.plans.starter);
  const pro = normalizePaidPlanConfig(plans.pro, DEFAULT_COMMERCE_SETTINGS.plans.pro);
  if (starter.popular && pro.popular) pro.popular = false;
  return {
    plans: { starter, pro },
    payment: {
      receiverName:
        settingsString(payment.receiverName, DEFAULT_COMMERCE_SETTINGS.payment.receiverName, 100) ||
        DEFAULT_COMMERCE_SETTINGS.payment.receiverName,
      upiId: settingsString(payment.upiId, DEFAULT_COMMERCE_SETTINGS.payment.upiId, 120),
      upiEnabled: settingsBoolean(payment.upiEnabled, DEFAULT_COMMERCE_SETTINGS.payment.upiEnabled),
      qrImageUrl: settingsString(payment.qrImageUrl, DEFAULT_COMMERCE_SETTINGS.payment.qrImageUrl, 750000),
      paymentLink: settingsString(payment.paymentLink, DEFAULT_COMMERCE_SETTINGS.payment.paymentLink, 600),
      paymentLinkEnabled: settingsBoolean(
        payment.paymentLinkEnabled,
        DEFAULT_COMMERCE_SETTINGS.payment.paymentLinkEnabled,
      ),
      bankDetails: settingsString(payment.bankDetails, DEFAULT_COMMERCE_SETTINGS.payment.bankDetails, 1200),
      bankEnabled: settingsBoolean(payment.bankEnabled, DEFAULT_COMMERCE_SETTINGS.payment.bankEnabled),
      instructions:
        settingsString(payment.instructions, DEFAULT_COMMERCE_SETTINGS.payment.instructions, 1200) ||
        DEFAULT_COMMERCE_SETTINGS.payment.instructions,
      googlePlay: {
        enabled: settingsBoolean(googlePlay.enabled, DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.enabled),
        packageName: settingsString(
          googlePlay.packageName,
          DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.packageName,
          140,
        ).toLowerCase(),
        starterSubscriptionId: settingsString(
          googlePlay.starterSubscriptionId,
          DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.starterSubscriptionId,
          120,
        )
          .trim()
          .toLowerCase(),
        starterOneTimeId: settingsString(
          googlePlay.starterOneTimeId,
          DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.starterOneTimeId,
          120,
        )
          .trim()
          .toLowerCase(),
        proSubscriptionId: settingsString(
          googlePlay.proSubscriptionId,
          DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.proSubscriptionId,
          120,
        )
          .trim()
          .toLowerCase(),
        proOneTimeId: settingsString(
          googlePlay.proOneTimeId,
          DEFAULT_COMMERCE_SETTINGS.payment.googlePlay.proOneTimeId,
          120,
        )
          .trim()
          .toLowerCase(),
      },
      razorpay: {
        enabled: settingsBoolean(
          asSettingsRecord(payment.razorpay).enabled,
          DEFAULT_COMMERCE_SETTINGS.payment.razorpay.enabled,
        ),
        keyId: settingsString(
          asSettingsRecord(payment.razorpay).keyId,
          DEFAULT_COMMERCE_SETTINGS.payment.razorpay.keyId,
          120,
        ),
      },
      admob: {
        bannerUnitId: settingsString(
          asSettingsRecord(payment.admob).bannerUnitId,
          DEFAULT_COMMERCE_SETTINGS.payment.admob.bannerUnitId,
          80,
        ).trim(),
        interstitialUnitId: settingsString(
          asSettingsRecord(payment.admob).interstitialUnitId,
          DEFAULT_COMMERCE_SETTINGS.payment.admob.interstitialUnitId,
          80,
        ).trim(),
        rewardedUnitId: settingsString(
          asSettingsRecord(payment.admob).rewardedUnitId,
          DEFAULT_COMMERCE_SETTINGS.payment.admob.rewardedUnitId,
          80,
        ).trim(),
      },
    },
    updatedAt: settingsString(source.updatedAt, '', 60) || undefined,
  };
};

export const validateCommerceSettings = (settings: CommerceSettings): string => {
  for (const plan of [settings.plans.starter, settings.plans.pro]) {
    if (!plan.name.trim()) return 'Enter both plan names.';
    if (!Number.isFinite(plan.price) || plan.price <= 0) return `${plan.name || 'Plan'} price must be above ₹0.`;
    if (!Number.isFinite(plan.validityDays) || plan.validityDays < 1)
      return `${plan.name || 'Plan'} validity must be at least 1 day.`;
    if (!plan.unlimited && (!Number.isFinite(plan.dailyLimit) || plan.dailyLimit < 1))
      return `${plan.name || 'Plan'} daily contact limit must be at least 1.`;
    if (plan.features.map((feature) => feature.trim()).filter(Boolean).length === 0)
      return `Add at least one benefit for ${plan.name || 'the plan'}.`;
  }
  const payment = settings.payment;
  if (!payment.receiverName.trim()) return 'Enter the payment receiver / payee name.';
  if (payment.upiEnabled && !/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test(payment.upiId.trim()))
    return 'Enter a correct UPI ID, or turn UPI payment off.';
  if (payment.paymentLinkEnabled) {
    try {
      const url = new URL(payment.paymentLink.trim());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Invalid URL');
    } catch {
      return 'Enter a correct payment link, or turn Payment Link off.';
    }
  }
  if (payment.bankEnabled && !payment.bankDetails.trim())
    return 'Enter bank receiving details, or turn Bank Transfer off.';
  const googlePlay = payment.googlePlay;
  if (googlePlay.enabled) {
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(googlePlay.packageName.trim()))
      return 'Enter the final Android package name for Google Play Billing, or turn Google Play Billing off.';
    const productIds = [
      googlePlay.starterSubscriptionId,
      googlePlay.starterOneTimeId,
      googlePlay.proSubscriptionId,
      googlePlay.proOneTimeId,
    ].map((productId) => productId.trim());
    if (productIds.some((productId) => !/^[a-z][a-z0-9._]*$/.test(productId)))
      return 'Enter all four Google Play product IDs exactly as created in Play Console (lowercase letters, numbers, dots or underscores).';
    if (new Set(productIds).size !== productIds.length)
      return 'Each Google Play product ID must be different. Do not reuse one product ID for two plans or purchase types.';
  }
  if (!payment.upiEnabled && !payment.paymentLinkEnabled && !payment.bankEnabled && !googlePlay.enabled)
    return 'Enable at least one real payment receiving method.';
  // Ad unit ids are optional overrides; a non-empty one must be a real AdMob unit id, because
  // saving a typo would silently switch that ad format off for every user.
  const admob = asSettingsRecord(payment.admob);
  const badUnit = (['bannerUnitId', 'interstitialUnitId', 'rewardedUnitId'] as const).find((key) => {
    const value = typeof admob[key] === 'string' ? admob[key].trim() : '';
    return Boolean(value) && !AD_UNIT_RE.test(value);
  });
  if (badUnit)
    return `AdMob ${badUnit.replace('UnitId', '')} unit id looks wrong. It must look like ca-app-pub-0123456789012345/1234567890 and must be a "Standard" (not Partner-bidding) unit.`;
  return '';
};

export const formatINR = (amount: number) =>
  `₹${Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/** Load the live commerce settings row (falls back to defaults when absent). */
export async function fetchCommerceSettings(): Promise<CommerceSettings> {
  const { data, error } = await supabase.rpc('get_app_setting', { p_setting_key: 'commerce' });
  if (error || !data) return normalizeCommerceSettings(DEFAULT_COMMERCE_SETTINGS);
  // get_app_setting is `returns table(payload, updated_at)` — PostgREST
  // answers with an ARRAY of rows; reading `.payload` off the array itself
  // silently dropped the live row and always fell back to defaults.
  const row = (Array.isArray(data) ? data[0] : data) as
    | { payload?: unknown; updated_at?: string }
    | undefined;
  if (!row?.payload) return normalizeCommerceSettings(DEFAULT_COMMERCE_SETTINGS);
  const settings = normalizeCommerceSettings({ ...(row.payload as object), updatedAt: row.updated_at });
  // Side effect on purpose: whoever loads commerce also pushes the live ad unit ids into
  // src/lib/adUnits.ts, so an ad-unit change reaches every phone without a new build.
  applyAdMobConfig(settings.payment.admob);
  void rememberAdUnits();
  return settings;
}

/** Persist commerce settings — admin-signed RPC, returns the error message or ''. */
export async function saveCommerceSettings(settings: CommerceSettings): Promise<string> {
  const normalized = normalizeCommerceSettings({ ...settings, updatedAt: new Date().toISOString() });
  const validationError = validateCommerceSettings(normalized);
  if (validationError) return validationError;
  const { data, error } = await supabase.rpc('set_app_setting_admin_auth', {
    p_setting_key: 'commerce',
    p_payload: normalized,
  });
  if (error) return error.message;
  if (data !== true) return 'Admin Auth session was not accepted. Payment settings were not saved.';
  return '';
}
