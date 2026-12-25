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

const getClient = (): SupabaseClient => {
  if (!isSupabaseConfigured) return UNCONFIGURED_STUB;
  if (!client) {
    client = createClient(supabaseUrl as string, supabaseAnonKey as string, {
      auth: {
        storage: AsyncStorage,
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
