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
      razorpay
        .open({
          key,
          amount: Math.round(input.amountInr * 100), // paise
          currency: 'INR',
          name: 'Pharma Jobs Sales',
          description: `${input.planName} plan — The MR to NSM Jobs Network`,
          prefill: {
            name: input.buyerName ?? '',
            email: input.buyerEmail ?? '',
            contact: input.buyerMobile ?? '',
          },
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
          const e = (err ?? {}) as Record<string, unknown>;
          const inner = (e.error ?? {}) as Record<string, unknown>;
          const code = String(e.code ?? inner.code ?? '').trim();
          const desc = String(
            e.description ?? inner.description ?? e.internal_description ?? inner.internal_description ?? '',
          ).trim();
          // No code and no message is what the SDK produces when the buyer simply
          // closes the sheet, so that stays a cancel rather than a scary failure.
          if (!code && !desc) finish('cancelled', '');
          else finish('failed', '', [code, desc].filter(Boolean).join(' — '));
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
