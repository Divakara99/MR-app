import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

/**
 * False when the APK was built without the required environment
 * (EXPO_PUBLIC_* is baked in at build time by Metro). The root layout
 * shows a full-screen diagnostics report in that case instead of letting
 * calls crash the app.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const CONFIG_ERROR =
  'Supabase environment missing in this build (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY).';

let client: SupabaseClient | null = null;

/**
 * Safe stand-in for an unconfigured build: every chained call resolves
 * `{ data, error }` with a config error instead of throwing, so screens
 * show empty/error states rather than crashing the app.
 */
function makeConfigErrorStub(): SupabaseClient {
  let proxy: SupabaseClient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stub: any = function stubCall() {
    return proxy;
  };
  proxy = new Proxy(stub, {
    get(_target, property) {
      if (property === 'then') {
        return (resolve?: (v: unknown) => void) => {
          resolve?.({ data: proxy, error: { message: CONFIG_ERROR } });
        };
      }
      if (property === 'error') return { message: CONFIG_ERROR };
      return proxy;
    },
    apply() {
      return proxy;
    },
  });
  return proxy as SupabaseClient;
}

const UNCONFIGURED_STUB = makeConfigErrorStub();

/**
 * A restored session must belong to THIS project.
 *
 * supabase-js v2 persists under exports.STORAGE_KEY = 'supabase.auth.token', which is
 * NOT namespaced by project. Any build once compiled against a different Supabase
 * workspace therefore leaves a session that every later build restores and starts
 * sending — and PostgREST does not validate a JWT `sub` against auth.users, so the
 * backend simply sees an identity that does not exist here. That is the real cause of
 * the "We couldn't find a member profile for this login" dead-end: the login worked, but
 * the request that resolved the role carried a foreign token. Survives app updates,
 * which is why reinstalling the APK did not clear it.
 *
 * Rather than change the storage key (which would log every existing member out), the
 * adapter below refuses to hand back a session whose token was minted by another host.
 * Anything it cannot parse is left alone — it must never destroy unrelated storage.
 */
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Decode one base64url segment without relying on Buffer/atob being polyfilled. */
function decodeBase64Url(input: string): string {
  let bits = '';
  for (const ch of input) {
    const idx = B64URL.indexOf(ch);
    if (idx < 0) continue;
    bits += idx.toString(2).padStart(6, '0');
  }
  let out = '';
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    out += String.fromCharCode(parseInt(bits.slice(i, i + 8), 2));
  }
  return out;
}

function tokenIssuer(token: unknown): string {
  if (typeof token !== 'string') return '';
  const parts = token.split('.');
  if (parts.length < 2) return '';
  try {
    const claims = JSON.parse(decodeBase64Url(parts[1])) as { iss?: unknown };
    return String(claims?.iss ?? '');
  } catch {
    return '';
  }
}

function hostOf(url: string): string {
  const value = String(url ?? '').trim().toLowerCase();
  try {
    return new URL(value).host;
  } catch {
    return value.replace(/^https?:\/\//, '').split('/')[0];
  }
}

const SUPABASE_HOST_SUFFIX = '.supabase.co';
const THIS_PROJECT_HOST = supabaseUrl ? hostOf(supabaseUrl) : '';

/**
 * Does this issuer belong to the backend this build talks to?
 *
 * The comparison is deliberately one-sided: only a host that is PROVABLY a different
 * Supabase project is rejected. `iss` is normally the project URL, but a project can serve
 * auth through a custom domain, and guessing about that would log real members out on every
 * launch — far worse than the bug this guards.
 */
function issuerIsForeignProject(issHost: string): boolean {
  if (!THIS_PROJECT_HOST || !issHost) return false;
  if (issHost === THIS_PROJECT_HOST) return false;
  return issHost.endsWith(SUPABASE_HOST_SUFFIX) && THIS_PROJECT_HOST.endsWith(SUPABASE_HOST_SUFFIX);
}

/** True when the stored payload may be handed back to the auth client. */
function sessionMatchesProject(raw: string): boolean {
  if (!THIS_PROJECT_HOST) return true;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return true; // not JSON we own (code verifier, v1 blob…) — never touch it
  }
  const record = parsed as Record<string, unknown>;
  const candidates = [
    (record?.currentSession as Record<string, unknown> | null | undefined)?.access_token,
    record?.access_token,
  ];
  const seen = candidates.some((t) => typeof t === 'string' && t.split('.').length === 3);
  if (!seen) return true; // signed-out marker / nothing to judge
  for (const token of candidates) {
    const iss = tokenIssuer(token);
    if (!iss) continue; // an old token without `iss` is not evidence of anything
    if (!issuerIsForeignProject(hostOf(iss))) return true;
  }
  return false;
}

const storage = {
  getItem: async (key: string): Promise<string | null> => {
    const raw = await AsyncStorage.getItem(key);
    if (raw === null) return null;
    if (sessionMatchesProject(raw)) return raw;
    // Drop it for real, so the poisoned entry cannot be re-read on the next launch.
    AsyncStorage.removeItem(key).catch(() => { /* cleanup is best effort */ });
    return null;
  },
  setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
  removeItem: (key: string) => AsyncStorage.removeItem(key),
};

const getClient = (): SupabaseClient => {
  if (!isSupabaseConfigured) return UNCONFIGURED_STUB;
  if (!client) {
    client = createClient(supabaseUrl as string, supabaseAnonKey as string, {
      auth: {
        storage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
};

/**
 * Single Supabase client for the mobile app.
 * - Persistent mobile auth sessions via AsyncStorage.
 * - detectSessionInUrl: false — there is no browser URL flow on native.
 * - Reads the public-tier (publishable) key only; never a secret key.
 * - Created lazily on first use so importing this module is safe during
 *   web prerendering (no window / localStorage exists there yet).
 * - In an unconfigured build every call resolves a config error instead
 *   of throwing at startup (see makeConfigErrorStub).
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get: (_target, property) => {
    const instance = getClient();
    const value = Reflect.get(instance, property);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
