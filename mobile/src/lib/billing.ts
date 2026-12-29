import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Payments — Google Play Billing + Razorpay ONLY (UPI / bank / payment-link
 * removed from the user-facing flow).
 *
 * Native modules (react-native-iap, react-native-razorpay) are lazy-required:
 * on web the modules never load and every call resolves 'unavailable', the
 * same pattern as lib/ads.ts. After a successful store/checkout payment the
 * payment id is recorded through record_app_purchase — the server derives
 * amount/validity/expiry from Admin-managed commerce settings, so a client
 * can never create a cheaper or longer plan.
 */

type PurchaseResult = 'completed' | 'unavailable' | 'failed' | 'cancelled';

type IapPurchase = {
  id?: string;
  ids?: string[] | null;
  productId?: string;
  transactionId?: string;
  purchaseToken?: string | null;
  purchaseState?: string | number | null;
};

type IapModule = {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<boolean>;
  fetchProducts: (params: { skus: string[]; type?: 'in-app' | 'subs' }) => Promise<Array<{ id?: string; productId?: string; title?: string; displayPrice?: string; price?: number }>>;
  requestPurchase: (params: {
    request: { google?: { skus: string[] } };
    type?: 'in-app' | 'subs';
  }) => Promise<IapPurchase | IapPurchase[] | void>;
  purchaseUpdatedListener: (cb: (p: IapPurchase) => void) => { remove: () => void };
  purchaseErrorListener: (cb: (e: { code?: string; message?: string }) => void) => { remove: () => void };
  finishTransaction: (p: { purchase: IapPurchase }) => Promise<unknown>;
};

let iapCached: IapModule | null | undefined;
let iapConnected = false;

function loadIap(): IapModule | null {
  if (Platform.OS !== 'android') return null;
  if (iapCached !== undefined) return iapCached;
  try {
    iapCached = require('react-native-iap') as IapModule;
  } catch {
    iapCached = null;
  }
  return iapCached;
}

const isPurchased = (p: IapPurchase): boolean =>
  p.purchaseState === 'purchased' || p.purchaseState === 1 || p.purchaseState === undefined;

const purchaseReference = (p: IapPurchase): string =>
  String(p.transactionId ?? p.purchaseToken ?? p.id ?? '').trim();

/**
 * Google Play Billing — loads the product and starts the Play purchase flow.
 * Resolves { status, reference } where reference is the Google order id /
 * purchase token recorded as the payment transaction id.
 */
export async function purchaseOnGooglePlay(sku: string): Promise<{ status: PurchaseResult; reference: string }> {
  const iap = loadIap();
  if (!iap) return { status: 'unavailable', reference: '' };
  try {
    if (!iapConnected) {
      await iap.initConnection();
      iapConnected = true;
    }
  } catch {
    // Already connected (or Play services unavailable) — attempt anyway.
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (status: PurchaseResult, reference: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      updatedSub.remove();
      errorSub.remove();
      resolve({ status, reference });
    };
    const guard = setTimeout(() => finish('failed', ''), 120000);

    const updatedSub = iap.purchaseUpdatedListener((purchase) => {
      try {
        void iap.finishTransaction({ purchase });
      } catch {
        /* ack best-effort */
      }
      if (!isPurchased(purchase)) return;
      const productId = purchase.productId ?? purchase.ids?.[0] ?? '';
      if (sku && productId && productId !== sku) {
        // A different product's pending purchase event — ignore ours resolves
        // on its own event; still finish() it, but do not resolve this flow.
        return;
      }
      finish('completed', purchaseReference(purchase));
    });
    const errorSub = iap.purchaseErrorListener((err) => {
      if (err?.code === 'E_USER_CANCELED' || err?.code === 'E_USER_CANCELLED') finish('cancelled', '');
      else finish('failed', '');
    });

    iap
      .requestPurchase({ request: { google: { skus: [sku] } }, type: 'subs' })
      .then((result) => {
        // Some SDK versions resolve directly instead of (only) via listener.
        const list = Array.isArray(result) ? result : result ? [result] : [];
        for (const purchase of list) {
          if (purchase && isPurchased(purchase)) {
            finish('completed', purchaseReference(purchase));
          }
        }
      })
      .catch(() => finish('failed', ''));
  });
}

/** Product title/price for the Play Billing card (null when unavailable). */
export async function fetchPlayProduct(
  sku: string,
): Promise<{ title: string; displayPrice: string } | null> {
  const iap = loadIap();
  if (!iap || !sku) return null;
  try {
    if (!iapConnected) {
      await iap.initConnection();
      iapConnected = true;
    }
    const subs = await iap.fetchProducts({ skus: [sku], type: 'subs' });
    const product = Array.isArray(subs) ? subs.find((p) => p.id === sku || p.productId === sku) : null;
    if (!product) {
      const oneTime = await iap.fetchProducts({ skus: [sku], type: 'in-app' }).catch(() => []);
      const p2 = Array.isArray(oneTime) ? oneTime.find((p) => p.id === sku || p.productId === sku) : null;
      if (!p2) return null;
      return { title: p2.title ?? sku, displayPrice: p2.displayPrice ?? '' };
    }
    return { title: product.title ?? sku, displayPrice: product.displayPrice ?? '' };
  } catch {
    return null;
  }
}

type RazorpayModule = {
  open: (options: Record<string, unknown>) => Promise<Record<string, string>>;
};

let razorpayCached: RazorpayModule | null | undefined;
let razorpayLoadError = '';

function loadRazorpay(): RazorpayModule | null {
  if (Platform.OS !== 'android') return null;
  // Only a SUCCESSFUL load is cached. The v3 wrapper runs TurboModuleRegistry
  // .getEnforcing() at require() time, so a single early failure used to cache
  // null forever and every later tap said "module not available" even once the
  // native module was ready.
  if (razorpayCached) return razorpayCached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-razorpay');
    const resolved = (mod.default ?? mod) as RazorpayModule;
    if (typeof resolved?.open !== 'function') {
      razorpayLoadError = 'the loaded module has no open() function';
      return null;
    }
    razorpayCached = resolved;
    razorpayLoadError = '';
    return razorpayCached;
  } catch (err) {
    razorpayLoadError = String((err as Error)?.message ?? err).slice(0, 180);
    return null;
  }
}

/**
 * The Android SDK reports failures as `{ code: 2, description: '{"error":{…}}' }` —
 * a numeric wrapper around a JSON string. Showing that verbatim produced a wall of
 * braces the user could not act on, so unwrap it and lead with the real code.
 */
function describeRazorpayError(err: unknown): string {
  const e = (err ?? {}) as Record<string, unknown>;
  const raw = e.description;
  let nested: Record<string, unknown> | null = null;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      nested = (parsed.error ?? parsed) as Record<string, unknown>;
    } catch {
      nested = null;
    }
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    nested = (obj.error ?? obj) as Record<string, unknown>;
  }
  const inner = (e.error ?? {}) as Record<string, unknown>;
  const src = nested ?? inner;
  const code = String(src.code ?? e.code ?? '').trim();
  const desc = String(
    src.description ?? (typeof raw === 'string' && !nested ? raw : '') ?? '',
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  const step = String(src.step ?? '').trim();
  const parts = [code, desc].filter(Boolean);
  let detail = parts.join(' — ') || String(e.code ?? 'unknown error');

  // Translate the cases that are actually actionable for a non-technical Admin.
  const flat = `${code} ${desc}`.toLowerCase();
  if (flat.includes('error in opening checkout')) {
    detail +=
      '. Razorpay rejected the request before the payment page could open — this is the key or the account, not the app.';
  } else if (flat.includes('key') && (flat.includes('does not exist') || flat.includes('invalid'))) {
    detail += '. The saved Razorpay Key ID is not valid — copy it again from Razorpay Dashboard > Settings > API Keys.';
  } else if (flat.includes('amount')) {
    detail += '. The amount sent was rejected as invalid.';
  }
  if (step && !flat.includes('opening checkout')) detail += ` (step: ${step})`;
  return detail;
}

/**
 * Razorpay checkout — opens the Razorpay sheet with the Admin-provided key.
 * Resolves the razorpay_payment_id recorded as the payment transaction id.
 * `detail` carries the reason for any failure: the v3 SDK rejects with
 * { code, description, internal_description } and that payload used to be
 * discarded, so a wrong key, a test key on a live account and a network
 * failure all looked like one generic "could not complete".
 */
export async function payWithRazorpay(input: {
  keyId: string;
  amountInr: number;
  planName: string;
  buyerName?: string;
  buyerEmail?: string;
  buyerMobile?: string;
}): Promise<{ status: PurchaseResult; reference: string; detail: string }> {
  const razorpay = loadRazorpay();
  if (!razorpay) {
    return {
      status: 'unavailable',
      reference: '',
      detail: razorpayLoadError
        ? `checkout module failed to load (${razorpayLoadError})`
        : 'checkout module is not present in this build',
    };
  }
  const key = String(input.keyId ?? '').trim();
  if (!key) return { status: 'failed', reference: '', detail: 'no Razorpay Key ID is configured' };
  if (!key.startsWith('rzp_')) {
    return {
      status: 'failed',
      reference: '',
      detail: 'the saved Key ID is malformed — it must start with rzp_live_ or rzp_test_',
    };
  }
  if (key.startsWith('rzp_test_')) {
    return {
      status: 'failed',
      reference: '',
      detail: 'the saved Key ID is a TEST key (rzp_test_). Real customers cannot pay with it — save the rzp_live_ key.',
    };
  }
  if (input.amountInr * 100 < 100) {
    return { status: 'failed', reference: '', detail: 'Razorpay needs at least ₹1 per transaction' };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (status: PurchaseResult, reference: string, detail = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve({ status, reference, detail });
    };
    // If the user backgrounds the phone mid-checkout the v3 event listener can be
    // killed without ever emitting success or error, which would leave the plan
    // card spinning forever. Settle it instead.
    const guard = setTimeout(
      () => finish('failed', '', 'no response from Razorpay — the checkout was closed before it reported a result'),
      90000,
    );

    try {
      const digits = String(input.buyerMobile ?? '').replace(/[^0-9]/g, '').slice(-10);
      // Anything non-ASCII (₹, em dashes) in these fields has been reported to break the
      // Android checkout parser, and the plan name already ends in "Plan".
      const ascii = (t: string) => t.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
      const buyerName = ascii(String(input.buyerName ?? '')).slice(0, 60);
      const buyerEmail = ascii(String(input.buyerEmail ?? '')).slice(0, 80);
      const prefill: Record<string, string> = {};
      // Empty strings are worse than absent fields — the SDK validates what it finds.
      if (buyerName) prefill.name = buyerName;
      if (buyerEmail) prefill.email = buyerEmail;
      if (/^[6-9]\d{9}$/.test(digits)) prefill.contact = `91${digits}`;

      razorpay
        .open({
          key,
          // MUST be a string. react-native-razorpay's Utils.readableMapToJson turns every
          // JS number into getDouble(), so `3000` arrived at the Android SDK as "3000.0" —
          // a decimal where integer paise are required. That produced
          // BAD_REQUEST_ERROR / "Error in opening checkout" / step payment_authentication
          // on a perfectly valid live key. Razorpay's own example passes amount: '5000'.
          amount: String(Math.round(input.amountInr * 100)),
          currency: 'INR',
          name: 'Pharma Jobs Sales',
          description: ascii(`${input.planName} - The MR to NSM Jobs Network`).slice(0, 90),
          prefill,
          theme: { color: '#0A4D8C' },
        })
        .then((result) => {
          const reference = String(
            result.razorpay_payment_id ?? result.paymentId ?? '',
          ).trim();
          if (!reference) finish('failed', '', 'checkout returned no payment id');
          else finish('completed', reference);
        })
        .catch((err) => {
          const detail = describeRazorpayError(err);
          // The SDK's bare numeric wrapper carries no real message: that is what the
          // buyer closing the sheet looks like, so it must not read as a failure.
          if (detail === 'unknown error' || /^\d+$/.test(detail)) finish('cancelled', '');
          else finish('failed', '', detail);
        });
    } catch (err) {
      finish('failed', '', `checkout could not start (${String((err as Error)?.message ?? err).slice(0, 160)})`);
    }
  });
}

/** Records a completed store/checkout payment server-side. */
export async function recordStorePayment(input: {
  role: string;
  name: string;
  mobile: string;
  email: string;
  plan: 'starter' | 'pro';
  amountInr: number;
  method: 'Google Play' | 'Razorpay';
  reference: string;
}): Promise<{ ok: boolean; message?: string }> {
  const { data, error } = await supabase.rpc('record_app_purchase', {
    p_role: input.role,
    p_name: input.name,
    p_mobile: input.mobile,
    p_email: (input.email ?? '').toLowerCase(),
    p_plan: input.plan,
    // Must match the Admin-set plan price exactly — the server compares it
    // against its own commerce settings and derives the real expiry itself.
    p_amount: input.amountInr,
    p_method: input.method,
    p_status: 'paid',
    p_transaction_id: input.reference,
    p_expires_at: null, // server derives validity from Admin settings
  });
  if (error) return { ok: false, message: error.message };
  if (data !== true) {
    return {
      ok: false,
      message:
        'The server did not accept this payment. If the plan is not active in a minute, raise a support ticket with this payment id: ' +
        input.reference,
    };
  }
  return { ok: true };
}
