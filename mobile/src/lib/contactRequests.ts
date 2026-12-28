import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Local mirror of "which candidates has this recruiter already requested".
 *
 * The server is the truth (public.app_sync_records, collection contact_requests)
 * and CandidatesScreen merges server ids into this list on load, but the flag is
 * kept locally as well so the tab stays honest while offline. That means a
 * cancellation has to clear BOTH sides — otherwise the Candidates tab keeps
 * showing "Requested" for a request Admin can no longer see, and the recruiter
 * cannot send a fresh one.
 */
const REQUESTED_KEY = 'pjs_requested_candidates';

/** The local list stores ids as sent to the server, sometimes prefixed. */
const aliases = (candidateId: string): string[] => [
  candidateId,
  candidateId.startsWith('supabase-') ? candidateId.slice('supabase-'.length) : `supabase-${candidateId}`,
];

export const readRequestedIds = async (): Promise<string[]> => {
  try {
    const raw = await AsyncStorage.getItem(REQUESTED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};

/** Records a new request locally and returns the updated list. */
export const markCandidateRequested = async (candidateId: string): Promise<string[]> => {
  const current = await readRequestedIds();
  const next = Array.from(new Set([...current, candidateId]));
  try {
    await AsyncStorage.setItem(REQUESTED_KEY, JSON.stringify(next));
  } catch {
    /* storage is a convenience cache only */
  }
  return next;
};

/** Removes a cancelled request (every id alias) from the local mirror. */
export const clearCandidateRequested = async (candidateId: string): Promise<string[]> => {
  const drop = new Set(aliases(candidateId));
  const next = (await readRequestedIds()).filter((id) => !drop.has(id));
  try {
    await AsyncStorage.setItem(REQUESTED_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
};
