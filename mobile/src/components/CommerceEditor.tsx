import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AdminHeader } from '@/components/AdminHeader';
import {
  type CommerceSettings,
  type PaidPlanId,
  fetchCommerceSettings,
  formatINR,
  normalizeCommerceSettings,
  saveCommerceSettings,
} from '@/lib/commerce';
import { adUnitLabel, getAdUnit, isAdUnitId } from '@/lib/adUnits';
import { colors } from '@/lib/theme';
import { formatStamp } from '@/lib/format';
import { SafeAreaView } from 'react-native-safe-area-context';

type Mode = 'plan' | 'payment';

const boolRow = (
  label: string,
  value: boolean,
  onChange: (v: boolean) => void,
  key: string,
) => ({ label, value, onChange, key });

export function CommerceEditor({ mode }: { mode: Mode }) {
  const [draft, setDraft] = useState<CommerceSettings | null>(null);
  const [savedAt, setSavedAt] = useState<string>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  // Google Play wiring is LIVE payment plumbing: one mistyped character in the
  // Package Name or a Product ID makes every Job Seeker purchase fail with
  // "item not available". The block therefore starts read-only and re-locks
  // itself after every save — editing needs a deliberate, confirmed unlock.
  const [gpUnlocked, setGpUnlocked] = useState(false);
  const [rzUnlocked, setRzUnlocked] = useState(false);
  // Ad unit ids are live monetisation config: one wrong character makes that format stop
  // serving silently, so this block is read-only until a confirmed unlock as well.
  const [adUnlocked, setAdUnlocked] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const settings = await fetchCommerceSettings();
      setDraft(settings);
      setSavedAt(settings.updatedAt ?? '');
      setError('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updatePlan = (planId: PaidPlanId, patch: Partial<CommerceSettings['plans'][PaidPlanId]>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextPlans = { ...prev.plans, [planId]: { ...prev.plans[planId], ...patch } };
      if (patch.popular) {
        const other: PaidPlanId = planId === 'starter' ? 'pro' : 'starter';
        nextPlans[other] = { ...nextPlans[other], popular: false };
      }
      if (patch.unlimited) nextPlans[planId] = { ...nextPlans[planId], dailyLimit: 9999 };
      return { ...prev, plans: nextPlans };
    });
  };

  const updatePayment = (patch: Partial<CommerceSettings['payment']>) => {
    setDraft((prev) => (prev ? { ...prev, payment: { ...prev.payment, ...patch } } : prev));
  };

  const updateGooglePlay = (patch: Partial<CommerceSettings['payment']['googlePlay']>) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            payment: { ...prev.payment, googlePlay: { ...prev.payment.googlePlay, ...patch } },
          }
        : prev,
    );
  };

  const toggleGooglePlayLock = () => {
    if (gpUnlocked) {
      setGpUnlocked(false);
      return;
    }
    Alert.alert(
      'Unlock Google Play Billing setup?',
      'These fields point the app at the products you created in Play Console. '
        + 'A wrong Package Name or Product ID breaks checkout for every Job Seeker.\n\n'
        + 'Values stay locked by default and lock again after you save.',
      [
        { text: 'Keep locked', style: 'cancel' },
        { text: 'Unlock to edit', style: 'destructive', onPress: () => setGpUnlocked(true) },
      ],
    );
  };

  const toggleRazorpayLock = () => {
    if (rzUnlocked) {
      setRzUnlocked(false);
      return;
    }
    Alert.alert(
      'Edit the Razorpay live key?',
      'This key moves real money. A wrong or test key makes every payment fail with &quot;could not complete&quot;.\n\n'
        + 'Values stay locked by default and lock again after you save.',
      [
        { text: 'Keep locked', style: 'cancel' },
        { text: 'Unlock to edit', style: 'destructive', onPress: () => setRzUnlocked(true) },
      ],
    );
  };

  const toggleAdLock = () => {
    if (adUnlocked) {
      setAdUnlocked(false);
      return;
    }
    Alert.alert(
      'Edit the AdMob unit ids?',
      'These are the units the app requests. They must be units AdMob lists under '
        + '"Ad unit serving type -> Standard": a Partner-bidding id is rejected by Google with '
        + '"invalid request" and no ad ever shows.\n\n'
        + 'Saving applies immediately on every device. No new build is needed.',
      [
        { text: 'Keep locked', style: 'cancel' },
        { text: 'Unlock to edit', style: 'destructive', onPress: () => setAdUnlocked(true) },
      ],
    );
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const saveError = await saveCommerceSettings(draft);
      if (saveError) {
        setError(saveError);
        return;
      }
      const latest = await fetchCommerceSettings();
      setDraft(latest);
      setSavedAt(latest.updatedAt ?? '');
      setGpUnlocked(false); // live payment wiring goes back behind the lock
      setRzUnlocked(false);
      Alert.alert(
        'Saved live ✅',
        mode === 'plan'
          ? 'Job Seekers will see the new price, validity and benefits.'
          : 'Job Seekers will see the latest payment receiving source.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !draft) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <AdminHeader title={mode === 'plan' ? 'Plan Settings' : 'Payment Settings'} />
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }

  const payment = draft.payment;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader
        title={mode === 'plan' ? 'Plan Settings' : 'Payment Settings'}
      />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          {mode === 'plan'
            ? 'Controls what a plan is: name, price, validity, daily contacts, purchase ON/OFF and the benefit lines shown on each Job Seeker plan card. Save after changing anything.'
            : 'Controls where money is received: Google Play Billing product IDs, Razorpay key, receiver name and instructions. In-app payments are Google Play Billing + Razorpay ONLY. Never enter a Razorpay key secret or Google service-account JSON here.'}
        </Text>
        {savedAt ? <Text style={styles.savedAt}>Last saved: {formatStamp(savedAt)}</Text> : null}

        {mode === 'plan' ? (
          <>
            <Text style={styles.groupLabel}>HOW TO FILL EACH PLAN CARD</Text>
            <View style={styles.guideGrid}>
              {[
                ['1', 'Name + price', 'Shown on the Job Seeker card and checkout.'],
                ['2', 'Validity days', 'Plan runs this many days. Free starts at expiry.'],
                ['3', 'Contacts per day', 'Daily number or Unlimited. Resets daily.'],
                ['4', 'ON/OFF + benefits', 'One short benefit per line, simple words.'],
              ].map(([n, t, d]) => (
                <View key={n} style={styles.guideCard}>
                  <View style={styles.guideNum}>
                    <Text style={styles.guideNumText}>{n}</Text>
                  </View>
                  <Text style={styles.guideTitle}>{t}</Text>
                  <Text style={styles.guideDesc}>{d}</Text>
                </View>
              ))}
            </View>

            {(['starter', 'pro'] as PaidPlanId[]).map((planId) => {
              const plan = draft.plans[planId];
              const accent = planId === 'starter' ? '#0284c7' : '#7c3aed';
              return (
                <View key={planId} style={[styles.planCard, { borderColor: planId === 'starter' ? '#bae6fd' : '#ddd6fe' }]}>
                  <View style={styles.planHead}>
                    <View style={[styles.planBadge, { backgroundColor: accent }]}>
                      <Text style={styles.planBadgeText}>{planId === 'starter' ? '⚡' : '👑'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.planTitle}>
                        {planId === 'starter' ? 'Starter Plan' : 'Pro Plan'}
                      </Text>
                      <Text style={styles.planSub}>
                        {planId === 'starter'
                          ? 'Lower-cost plan for regular daily applications.'
                          : 'Highest-access plan for serious daily job hunting.'}
                      </Text>
                    </View>
                    <View style={[styles.stateTag, { backgroundColor: plan.enabled ? '#dcfce7' : '#e2e8f0' }]}>
                      <Text style={[styles.stateText, { color: plan.enabled ? '#15803d' : '#475569' }]}>
                        {plan.enabled ? 'PURCHASE ON' : 'PURCHASE OFF'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.previewBox}>
                    <Text style={styles.previewLabel}>Job Seeker will read this in simple words:</Text>
                    <Text style={styles.previewText}>
                      Pay <Text style={styles.bold}>{formatINR(plan.price)}</Text>. Use for{' '}
                      <Text style={styles.bold}>{plan.validityDays || 0} days</Text>. Open{' '}
                      <Text style={styles.bold}>{plan.unlimited ? 'unlimited' : `${plan.dailyLimit || 0}`}</Text>{' '}
                      hiring contacts every day without contact-reveal ads.
                    </Text>
                  </View>

                  <Field label="Plan Name" value={plan.name} onChangeText={(t) => updatePlan(planId, { name: t })} />
                  <View style={styles.row2}>
                    <View style={{ flex: 1 }}>
                      <Field
                        label="Price (₹)"
                        value={String(plan.price)}
                        keyboardType="numeric"
                        onChangeText={(t) => updatePlan(planId, { price: Number(t) || 0 })}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field
                        label="Validity (days)"
                        value={String(plan.validityDays)}
                        keyboardType="numeric"
                        onChangeText={(t) => updatePlan(planId, { validityDays: Number(t) || 0 })}
                      />
                    </View>
                  </View>
                  <Field
                    label="Direct Contacts Per Day"
                    value={plan.unlimited ? 'Unlimited' : String(plan.dailyLimit)}
                    keyboardType="numeric"
                    editable={!plan.unlimited}
                    onChangeText={(t) => updatePlan(planId, { dailyLimit: Number(t) || 0 })}
                  />

                  <View style={styles.checkRow}>
                    <CheckPill label="Purchase ON" value={plan.enabled} onChange={(v) => updatePlan(planId, { enabled: v })} />
                    <CheckPill label="Unlimited contacts" value={plan.unlimited} onChange={(v) => updatePlan(planId, { unlimited: v })} />
                    <CheckPill label="Most Popular" value={plan.popular} onChange={(v) => updatePlan(planId, { popular: v })} />
                  </View>

                  <Field
                    label="Plan Benefits (one benefit per line)"
                    value={plan.features.join('\n')}
                    multiline
                    onChangeText={(t) => updatePlan(planId, { features: t.split('\n') })}
                  />
                  <Text style={styles.hint}>
                    One short, clear benefit per line. The contacts/day line is added automatically. Do not
                    promise a job or interview.
                  </Text>

                  <View style={styles.livePreview}>
                    <Text style={styles.livePreviewLabel}>LIVE CARD PREVIEW AFTER SAVE</Text>
                    <Text style={styles.livePreviewTitle}>
                      {plan.name || (planId === 'starter' ? 'Starter' : 'Pro')} — {formatINR(plan.price)} /{' '}
                      {plan.validityDays || 0} days
                    </Text>
                    <Text style={styles.livePreviewSub}>
                      {plan.unlimited ? 'Unlimited' : `${plan.dailyLimit || 0}/day`} direct hiring contacts •{' '}
                      {plan.enabled ? 'Purchase ON' : 'Purchase OFF'}
                      {plan.popular ? ' • Most Popular' : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </>
        ) : (
          <>
            <Text style={styles.groupLabel}>METHOD STATUS</Text>
            <View style={styles.methodsGrid}>
              {[
                {
                  label: 'Razorpay',
                  ready: payment.razorpay.enabled && Boolean(payment.razorpay.keyId.trim()),
                  detail: payment.razorpay.enabled
                    ? payment.razorpay.keyId.trim() || 'Key ID not added'
                    : 'Razorpay OFF',
                },
                {
                  label: 'Google Play Billing',
                  ready:
                    payment.googlePlay.enabled &&
                    Boolean(
                      payment.googlePlay.packageName.trim() &&
                        payment.googlePlay.starterSubscriptionId.trim() &&
                        payment.googlePlay.starterOneTimeId.trim() &&
                        payment.googlePlay.proSubscriptionId.trim() &&
                        payment.googlePlay.proOneTimeId.trim(),
                    ),
                  detail: payment.googlePlay.enabled
                    ? `${payment.googlePlay.packageName || 'Package name not added'} • server secret + test purchase still required`
                    : 'Google Play Billing OFF',
                },
              ].map((m) => (
                <View key={m.label} style={[styles.methodCard, m.ready ? styles.methodReady : styles.methodNot]}>
                  <View style={styles.methodHead}>
                    <Text style={styles.methodName} numberOfLines={1}>{m.label}</Text>
                    <View style={[styles.stateTag, { backgroundColor: m.ready ? '#059669' : '#e2e8f0' }]}>
                      <Text style={[styles.stateText, { color: m.ready ? '#fff' : '#475569' }]}>
                        {m.ready ? 'READY' : 'NOT READY'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.methodDetail} numberOfLines={2}>{m.detail}</Text>
                </View>
              ))}
            </View>

            <View style={styles.formCard}>
              <Field label="Receiver / Payee Name" value={payment.receiverName} onChangeText={(t) => updatePayment({ receiverName: t })} />
              <Text style={styles.noteText}>
                In-app payments use ONLY Google Play Billing and Razorpay. UPI / bank / payment-link are no
                longer shown to users (kept only for old payment history).
              </Text>
              <ToggleRow
                label="Razorpay ON (cards, UPI, wallets, netbanking via Razorpay checkout)"
                value={payment.razorpay.enabled}
                onChange={(v) => updatePayment({ razorpay: { ...payment.razorpay, enabled: v } })}
                dark
              />
              {/* The two settings are independent and that bit us: a live key was
                  saved while this switch stayed off, so every Razorpay button on the
                  Plans screen rendered dead with no explanation. State it outright. */}
              {payment.razorpay.keyId.trim() && !payment.razorpay.enabled ? (
                <Text style={styles.rzWarn}>
                  ⚠️ A key is saved but Razorpay is OFF — Job Seekers cannot pay with it. Turn the switch on
                  above, then tap Save.
                </Text>
              ) : null}
              <View style={[styles.gpCard, !rzUnlocked && styles.gpCardLocked]}>
                <View style={styles.gpLockRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.gpLockTitle}>
                      {rzUnlocked ? '🔓 Razorpay Key ID — editing unlocked' : '🔒 Razorpay Key ID — locked'}
                    </Text>
                    <Text style={styles.gpLockSub}>
                      {rzUnlocked
                        ? 'Paste the rzp_live_ key from the Razorpay Dashboard. A rzp_test_ key cannot take real money.'
                        : 'Tap ✏️ Edit to change the live key. Locks again after saving.'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={toggleRazorpayLock}
                    style={[styles.gpEditBtn, rzUnlocked && styles.gpEditBtnOpen]}
                  >
                    <Text style={[styles.gpEditBtnText, rzUnlocked && { color: '#0f172a' }]}>
                      {rzUnlocked ? '🔒 Lock now' : '✏️ Edit'}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Field
                  label="Razorpay Key ID (rzp_test_… / rzp_live_…)"
                  value={payment.razorpay.keyId}
                  autoCapitalize="none"
                  mono
                  dark
                  editable={rzUnlocked}
                  onChangeText={(t) => updatePayment({ razorpay: { ...payment.razorpay, keyId: t.trim() } })}
                  placeholder="rzp_live_xxxxxxxx"
                />
                {payment.razorpay.keyId.trim() && !payment.razorpay.keyId.trim().startsWith('rzp_live_') ? (
                  <Text style={styles.rzWarn}>
                    ⚠️ This does not look like a live key — it starts with
                    &quot;{payment.razorpay.keyId.trim().slice(0, 8)}&quot; instead of rzp_live_.
                  </Text>
                ) : null}
                {!rzUnlocked ? (
                  <Text style={styles.gpLockedNote}>
                    Read-only view. Payments use this key right now, so it cannot be typed into by accident.
                  </Text>
                ) : null}
              </View>
              <View style={[styles.gpCard, !adUnlocked && styles.gpCardLocked]}>
                <View style={styles.gpLockRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.gpLockTitle}>
                      {adUnlocked ? '🔓 AdMob ad units — editing unlocked' : '🔒 AdMob ad units — locked'}
                    </Text>
                    <Text style={styles.gpLockSub}>
                      {adUnlocked
                        ? 'Paste ids from AdMob -> Apps -> Pharma Jobs Sales -> Ad units with the serving-type filter on "Standard". An empty field keeps the id compiled into the app.'
                        : 'Tap ✏️ Edit to change the ad unit ids. Saving takes effect immediately — no build, no Play review.'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={toggleAdLock}
                    style={[styles.gpEditBtn, adUnlocked && styles.gpEditBtnOpen]}
                  >
                    <Text style={[styles.gpEditBtnText, adUnlocked && { color: '#0f172a' }]}>
                      {adUnlocked ? '🔒 Lock now' : '✏️ Edit'}
                    </Text>
                  </TouchableOpacity>
                </View>
                {(
                  [
                    ['bannerUnitId', 'Banner unit id (Standard) — bottom / in-feed ad'],
                    ['interstitialUnitId', 'Interstitial unit id (Standard) — between screens'],
                    ['rewardedUnitId', 'Rewarded unit id (Standard) — video that unlocks contacts'],
                  ] as const
                ).map(([key, label]) => {
                  const raw = String(payment.admob[key] ?? '');
                  const trimmed = raw.trim();
                  const bad = Boolean(trimmed) && !isAdUnitId(trimmed);
                  return (
                    <View key={key}>
                      <Field
                        label={label}
                        value={raw}
                        autoCapitalize="none"
                        mono
                        dark
                        editable={adUnlocked}
                        placeholder="ca-app-pub-0123456789012345/1234567890"
                        onChangeText={(t) => updatePayment({ admob: { ...payment.admob, [key]: t.trim() } })}
                      />
                      {bad ? (
                        <Text style={styles.rzWarn}>
                          ⚠️ Not a valid unit id — copy it with the icon in AdMob. It must look like
                          ca-app-pub-…/… with digits only.
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
                <Text style={styles.gpLockedNote}>
                  In use right now: banner {adUnitLabel(getAdUnit('banner'))} · interstitial{' '}
                  {adUnitLabel(getAdUnit('interstitial'))} · rewarded {adUnitLabel(getAdUnit('rewarded'))}.
                  Saving re-points all three for every device on its next screen.
                </Text>
              </View>
              <Field
                label="Instructions Shown to Job Seeker"
                value={payment.instructions}
                multiline
                onChangeText={(t) => updatePayment({ instructions: t })}
              />
            </View>

            <View style={[styles.gpCard, !gpUnlocked && styles.gpCardLocked]}>
              <View style={styles.gpLockRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gpLockTitle}>
                    {gpUnlocked ? '🔓 Google Play Billing — editing unlocked' : '🔒 Google Play Billing — locked'}
                  </Text>
                  <Text style={styles.gpLockSub}>
                    {gpUnlocked
                      ? 'Careful: these IDs must match Play Console exactly, or users see "item not available".'
                      : 'Tap ✏️ Edit to change the package name or product IDs. Locks again after saving.'}
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={toggleGooglePlayLock}
                  style={[styles.gpEditBtn, gpUnlocked && styles.gpEditBtnOpen]}
                >
                  <Text style={[styles.gpEditBtnText, gpUnlocked && { color: '#0f172a' }]}>
                    {gpUnlocked ? '🔒 Lock now' : '✏️ Edit'}
                  </Text>
                </TouchableOpacity>
              </View>

              <ToggleRow
                label="Google Play Billing ON (Job Seekers pay inside the plan card)"
                value={payment.googlePlay.enabled}
                onChange={(v) => updateGooglePlay({ enabled: v })}
                disabled={!gpUnlocked}
                dark
              />
              <Field
                label="Final Android Package Name"
                value={payment.googlePlay.packageName}
                autoCapitalize="none"
                mono
                editable={gpUnlocked}
                onChangeText={(t) => updateGooglePlay({ packageName: t.trim().toLowerCase() })}
                placeholder="in.pharmajobssales.app"
                dark
              />
              <Text style={styles.gpHint}>
                Use the final package from the signed Android release. Never enter a Google service-account
                JSON or private key here.
              </Text>
              <Field label="Starter Monthly Subscription Product ID" value={payment.googlePlay.starterSubscriptionId} autoCapitalize="none" mono dark editable={gpUnlocked} onChangeText={(t) => updateGooglePlay({ starterSubscriptionId: t.trim().toLowerCase() })} placeholder="starter_monthly" />
              <Field label="Starter 30-Day Pass Product ID (optional)" value={payment.googlePlay.starterOneTimeId} autoCapitalize="none" mono dark editable={gpUnlocked} onChangeText={(t) => updateGooglePlay({ starterOneTimeId: t.trim().toLowerCase() })} placeholder="starter_30_days" />
              <Field label="Pro Monthly Subscription Product ID" value={payment.googlePlay.proSubscriptionId} autoCapitalize="none" mono dark editable={gpUnlocked} onChangeText={(t) => updateGooglePlay({ proSubscriptionId: t.trim().toLowerCase() })} placeholder="pro_monthly" />
              <Field label="Pro 30-Day Pass Product ID (optional)" value={payment.googlePlay.proOneTimeId} autoCapitalize="none" mono dark editable={gpUnlocked} onChangeText={(t) => updateGooglePlay({ proOneTimeId: t.trim().toLowerCase() })} placeholder="pro_30_days" />
              <Text style={styles.gpHint}>
                The two subscription IDs are what Job Seekers actually buy. The 30-day pass IDs are kept for
                a future one-time purchase option and must stay filled and unique.
              </Text>
              {!gpUnlocked ? (
                <Text style={styles.gpLockedNote}>
                  Read-only view. Purchases use these values right now, so they cannot be typed into by
                  accident.
                </Text>
              ) : null}
            </View>
          </>
        )}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          <TouchableOpacity onPress={() => void load()} style={styles.ghostBtn} disabled={busy}>
            <Text style={styles.ghostText}>Refresh live settings</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void save()} style={[styles.saveBtn, busy && { opacity: 0.6 }]} disabled={busy}>
            <Text style={styles.saveText}>
              {busy ? 'Saving…' : mode === 'plan' ? 'Save Plan Settings' : 'Save Payment Settings'}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={{ height: 48 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  editable = true,
  keyboardType = 'default',
  autoCapitalize,
  mono,
  dark,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  multiline?: boolean;
  editable?: boolean;
  keyboardType?: 'default' | 'numeric';
  autoCapitalize?: 'none' | 'words';
  mono?: boolean;
  dark?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, dark && { color: '#94a3b8' }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        multiline={multiline}
        editable={editable}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          mono && styles.inputMono,
          dark && styles.inputDark,
          !editable && { backgroundColor: '#f1f5f9', color: '#94a3b8' },
        ]}
      />
    </View>
  );
}

function ToggleRow({
  label,
  value,
  onChange,
  dark,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  dark?: boolean;
  disabled?: boolean;
}) {
  return (
    <View
      style={[
        styles.toggleRow,
        dark && { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.14)' },
        disabled && { opacity: 0.55 },
      ]}
    >
      <Text style={[styles.toggleLabel, dark && { color: '#e2e8f0' }]} numberOfLines={2}>
        {label}
      </Text>
      {/* A locked switch is the point: the live Play Billing toggle cannot be
          flipped by an accidental tap next to it. */}
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: '#10b981', false: '#cbd5e1' }}
      />
    </View>
  );
}

function CheckPill({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <TouchableOpacity onPress={() => onChange(!value)} style={[styles.checkPill, value && styles.checkPillOn]}>
      <Text style={[styles.checkPillText, value && styles.checkPillTextOn]}>{value ? '✓ ' : ''}
        {label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 12 },
  intro: { color: '#475569', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  savedAt: { color: '#94a3b8', fontSize: 11, fontWeight: '700' },
  groupLabel: { fontSize: 10, fontWeight: '900', letterSpacing: 1.3, color: '#0369a1', marginTop: 4 },
  guideGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  guideCard: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: '#f0f9ff',
    borderColor: '#bae6fd',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  guideNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0369a1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideNumText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  guideTitle: { fontSize: 12, fontWeight: '900', color: '#0f172a' },
  guideDesc: { fontSize: 10.5, color: '#64748b', lineHeight: 14 },
  planCard: { backgroundColor: '#fff', borderWidth: 1.5, borderRadius: 16, padding: 12, gap: 10 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  planBadge: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  planBadgeText: { fontSize: 14 },
  planTitle: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  planSub: { fontSize: 10.5, color: '#64748b', fontWeight: '600', marginTop: 1 },
  stateTag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  stateText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.4 },
  previewBox: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, gap: 3 },
  previewLabel: { fontSize: 10, fontWeight: '900', color: '#0f172a' },
  previewText: { fontSize: 11.5, color: '#475569', lineHeight: 16 },
  bold: { fontWeight: '900', color: '#0f172a' },
  field: { gap: 5 },
  fieldLabel: { fontSize: 11.5, fontWeight: '800', color: '#334155' },
  noteText: { fontSize: 11.5, color: '#64748b', lineHeight: 16, fontWeight: '600' },
  input: {
    backgroundColor: '#fff',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  inputMultiline: { minHeight: 84, textAlignVertical: 'top' },
  inputMono: { fontFamily: 'monospace', fontSize: 13 },
  inputDark: { backgroundColor: '#0f172a', borderColor: '#334155', color: '#f1f5f9' },
  row2: { flexDirection: 'row', gap: 10 },
  checkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  checkPill: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  checkPillOn: { backgroundColor: '#ecfeff', borderColor: '#06b6d4' },
  checkPillText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  checkPillTextOn: { color: '#0e7490' },
  hint: { fontSize: 10.5, color: '#94a3b8', lineHeight: 14 },
  livePreview: { backgroundColor: '#0f172a', borderRadius: 10, padding: 10, gap: 3 },
  livePreviewLabel: { fontSize: 9, fontWeight: '900', letterSpacing: 1, color: '#7dd3fc' },
  livePreviewTitle: { fontSize: 12.5, fontWeight: '900', color: '#fff' },
  livePreviewSub: { fontSize: 10.5, color: '#cbd5e1', fontWeight: '600' },
  methodsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  methodCard: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderRadius: 12, padding: 10, gap: 4 },
  methodReady: { borderColor: '#a7f3d0', backgroundColor: '#fff' },
  methodNot: { borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  methodHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  methodName: { flex: 1, fontSize: 12.5, fontWeight: '900', color: '#0f172a' },
  methodDetail: { fontSize: 10.5, color: '#64748b', fontWeight: '600' },
  formCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 12, gap: 10 },
  qrWrap: { gap: 8, alignItems: 'flex-start' },
  qrImage: { width: 160, height: 160, borderRadius: 10, backgroundColor: '#f1f5f9' },
  removeBtn: { borderWidth: 1.5, borderColor: '#dc2626', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 },
  removeText: { color: '#dc2626', fontWeight: '900', fontSize: 12 },
  gpCard: { backgroundColor: '#0f172a', borderRadius: 14, padding: 12, gap: 10, borderWidth: 1, borderColor: '#1e293b' },
  gpCardLocked: { borderColor: '#334155', backgroundColor: '#0b1220' },
  gpLockRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  gpLockTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '900' },
  gpLockSub: { color: '#94a3b8', fontSize: 10.5, lineHeight: 15, marginTop: 2 },
  gpEditBtn: {
    borderWidth: 1,
    borderColor: '#38bdf8',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: 'rgba(56,189,248,0.12)',
  },
  gpEditBtnOpen: { backgroundColor: '#e2e8f0', borderColor: '#94a3b8' },
  gpEditBtnText: { color: '#38bdf8', fontSize: 12, fontWeight: '900' },
  gpLockedNote: { color: '#64748b', fontSize: 10.5, fontStyle: 'italic' },
  rzWarn: { color: '#FCA5A5', fontSize: 11.5, fontWeight: '800', lineHeight: 16 },
  gpHint: { fontSize: 10.5, color: '#94a3b8', lineHeight: 15 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  toggleLabel: { flex: 1, fontSize: 12.5, fontWeight: '800', color: '#0f172a' },
  errorBox: { backgroundColor: '#fef2f2', borderColor: '#fecaca', borderWidth: 1, borderRadius: 10, padding: 10 },
  errorText: { color: '#b91c1c', fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  ghostBtn: {
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 13,
    backgroundColor: '#fff',
  },
  ghostText: { fontWeight: '900', fontSize: 13, color: '#475569' },
  saveBtn: { flex: 1, backgroundColor: '#0f172a', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: '#fff', fontWeight: '900', fontSize: 14 },
});
