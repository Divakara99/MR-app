import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase environment. Copy .env.example to .env and fill EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY.',
  );
}

let client: SupabaseClient | null = null;

const getClient = (): SupabaseClient => {
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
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
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get: (_target, property) => {
    const instance = getClient();
    const value = Reflect.get(instance, property);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
