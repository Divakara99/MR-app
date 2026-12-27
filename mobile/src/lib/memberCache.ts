import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Stale-while-revalidate cache for member data.
 *
 * Every "my …" screen in the app used to render nothing until its Supabase RPC
 * answered, which is what made Profile feel like it "hangs" on a slow
 * connection. The rule here is simple: paint the last known data immediately,
 * then replace it when the network answers.
 *
 * Entries are keyed by Auth user id, so a shared device can never show the
 * previous member's profile, and sign-out clears them.
 */

const keyFor = (userId: string, name: string): string => `pjs_${name}_v1:${userId}`;

export const readMemberCache = async <T>(userId: string | undefined, name: string): Promise<T | null> => {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId, name));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

export const writeMemberCache = async (userId: string | undefined, name: string, value: unknown): Promise<void> => {
  if (!userId) return;
  try {
    await AsyncStorage.setItem(keyFor(userId, name), JSON.stringify(value));
  } catch {
    /* cache is best-effort — a full/quota'd store must never break a screen */
  }
};

export const clearMemberCache = async (userId: string | undefined, name: string): Promise<void> => {
  if (!userId) return;
  try {
    await AsyncStorage.removeItem(keyFor(userId, name));
  } catch {
    /* ignore */
  }
};

/** Sign-out hygiene: drop every cached entry for this member. */
export const clearAllMemberCache = async (userId: string | undefined): Promise<void> => {
  if (!userId) return;
  const suffix = `:${userId}`;
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter((k) => k.startsWith('pjs_') && k.endsWith(suffix));
    if (mine.length > 0) await AsyncStorage.multiRemove(mine);
  } catch {
    /* ignore */
  }
};
