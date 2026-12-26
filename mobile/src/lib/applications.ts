import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';

/**
 * Job applications — tracked PER CHANNEL so a seeker can apply to the same
 * vacancy through WhatsApp AND Email (each channel independent).
 *
 * Local: AsyncStorage map { [jobId]: { whatsapp?: ISO-date, email?: ISO-date } }
 *        (first application date per channel is kept forever).
 * Server: public.app_job_applications (one row per mobile+job+channel),
 *         written best-effort via record_app_application; the Applied Jobs
 *         page prefers the server list (survives reinstalls, joins job data)
 *         and falls back to the local map.
 */

const APPLIED_V2_KEY = 'pjs_applied_jobs_v2';
const APPLIED_LEGACY_KEY = 'pjs_applied_jobs';

export type ApplicationChannel = 'whatsapp' | 'email';

export type AppliedChannels = {
  whatsapp?: string;
  email?: string;
};

export type AppliedMap = Record<string, AppliedChannels>;

export const emptyAppliedMap = (): AppliedMap => ({});

export async function loadAppliedMap(): Promise<AppliedMap> {
  try {
    // Migrate the legacy array (job ids only, channel unknown) once.
    const legacyRaw = await AsyncStorage.getItem(APPLIED_LEGACY_KEY);
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw) as unknown;
        if (Array.isArray(legacy) && legacy.length > 0) {
          const migrated: AppliedMap = {};
          for (const id of legacy) {
            if (typeof id === 'string' && id) migrated[id] = {};
          }
          const currentRaw = await AsyncStorage.getItem(APPLIED_V2_KEY);
          if (!currentRaw) {
            await AsyncStorage.setItem(APPLIED_V2_KEY, JSON.stringify(migrated));
          }
        }
      } catch {
        /* corrupt legacy data — ignore */
      }
      await AsyncStorage.removeItem(APPLIED_LEGACY_KEY);
    }

    const raw = await AsyncStorage.getItem(APPLIED_V2_KEY);
    if (!raw) return emptyAppliedMap();
    const parsed = JSON.parse(raw) as AppliedMap;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyAppliedMap();
    const clean: AppliedMap = {};
    for (const [jobId, channels] of Object.entries(parsed)) {
      if (!jobId || !channels || typeof channels !== 'object') continue;
      clean[jobId] = {
        whatsapp: typeof channels.whatsapp === 'string' ? channels.whatsapp : undefined,
        email: typeof channels.email === 'string' ? channels.email : undefined,
      };
    }
    return clean;
  } catch {
    return emptyAppliedMap();
  }
}

export async function saveAppliedMap(map: AppliedMap): Promise<void> {
  try {
    await AsyncStorage.setItem(APPLIED_V2_KEY, JSON.stringify(map));
  } catch {
    /* local-only best effort */
  }
}

/** Records one channel locally (keeps the FIRST date) and syncs best-effort. */
export async function recordApplicationChannel(
  previous: AppliedMap,
  jobId: string,
  channel: ApplicationChannel,
): Promise<AppliedMap> {
  const entry = previous[jobId] ?? {};
  const now = new Date().toISOString();
  const next: AppliedMap = {
    ...previous,
    [jobId]: {
      ...entry,
      [channel]: entry[channel] ?? now,
    },
  };
  await saveAppliedMap(next);
  try {
    await supabase.rpc('record_app_application', {
      p_job_id: jobId,
      p_channel: channel,
    });
  } catch {
    /* server sync is best-effort — local record already saved */
  }
  return next;
}

/** One applied job as returned by the server list (joined with job data). */
export type ServerApplication = {
  jobId: string;
  channels: AppliedChannels;
  title: string;
  company: string;
  hq: string;
};

/** Server-side list of the signed-in seeker's applications (all devices). */
export async function fetchServerApplications(): Promise<ServerApplication[] | null> {
  try {
    const { data, error } = await supabase.rpc('list_app_applications_for_current_user');
    if (error || !Array.isArray(data)) return null;
    const grouped = new Map<string, ServerApplication>();
    for (const row of data as Array<{
      job_id: string;
      channel: string;
      applied_at: string;
      title: string | null;
      company: string | null;
      hq: string | null;
    }>) {
      if (!row?.job_id) continue;
      const existing = grouped.get(row.job_id);
      const when = row.applied_at ? new Date(row.applied_at).toISOString() : undefined;
      if (existing) {
        if (row.channel === 'whatsapp' && when) existing.channels.whatsapp = existing.channels.whatsapp ?? when;
        if (row.channel === 'email' && when) existing.channels.email = existing.channels.email ?? when;
      } else {
        grouped.set(row.job_id, {
          jobId: row.job_id,
          channels: {
            whatsapp: row.channel === 'whatsapp' ? when : undefined,
            email: row.channel === 'email' ? when : undefined,
          },
          title: row.title ?? '',
          company: row.company ?? '',
          hq: row.hq ?? '',
        });
      }
    }
    return [...grouped.values()];
  } catch {
    return null;
  }
}
