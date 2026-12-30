/**
 * WHICH AD UNIT IDS THE APP ACTUALLY USES.
 *
 * The real failure this exists to prevent: an ad unit id used to be a `const` inside
 * src/lib/ads.ts, so correcting one meant shipping a new AAB, waiting for Play review
 * and updating every phone. The 1021 investigation proved how expensive that is — the
 * AdMob console showed `pharma-banner-anchor` (…4502467616) and `pharma-interstitial-apply`
 * (…6901400241) under the **"Partner bidding"** serving type and only the rewarded unit
 * under **"Standard"**. A partner-bidding unit is an exchange object, not something your own
 * SDK may request, so the banner request was rejected with `error-code-invalid-request`
 * ("the ad unit ID was incorrect") while the code that sent it looked flawless.
 *
 * So: the three ids below are FALLBACKS. The live values come from
 * `app_settings.commerce → payment.admob` (Admin → Payment Settings → AdMob ad units) and are
 * applied at runtime, which means a new ad unit can be adopted in seconds with no build and
 * no review.
 *
 * Rules this file enforces:
 *  • Only a syntactically valid AdMob unit id is accepted (`ca-app-pub-<16 digits>/<id>`).
 *    A typo must never replace a working id, so an invalid value is IGNORED, not stored.
 *  • Whatever the console accepted is mirrored to AsyncStorage, so the app keeps using the
 *    correct units on a cold start while offline instead of falling back to the compiled
 *    defaults (which is exactly the state that produced the invalid-request loop).
 *  • Nothing here decides WHO sees an ad — that stays in src/lib/adRules.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export const COMPILED_UNITS = {
  // ⚠️ These two are the console's **Partner bidding** objects, which the SDK may not request —
  // kept deliberately so a cold start with no database config shows the honest
  // `error-code-invalid-request` (self-healed into "this unit is not a Standard ad unit")
  // instead of silently serving Google's test inventory. Replace them in
  // Admin → Payment Settings → AdMob ad units with the Standard ids you create; that is a
  // 30-second change with no build and no Play review.
  banner: 'ca-app-pub-3694622521401615/4502467616',
  interstitial: 'ca-app-pub-3694622521401615/6901400241',
  // `pharma-rewarded-contact-unlock` — the one unit that exists under **Standard** serving.
  // The value shipped in 1.2.8 (`…/5019287023`) was never in the console, which is why the
  // contact-unlock reward could not fill even on a device with connectivity.
  rewarded: 'ca-app-pub-3694622521401615/5019287070',
} as const;

export type AdKind = keyof typeof COMPILED_UNITS;

/** `ca-app-pub-` + publisher id + `/` + 6-12 digit unit suffix. */
export const AD_UNIT_RE = /^ca-app-pub-\d{16}\/\d{6,12}$/;

const CACHE_KEY = 'pharmajobs.ad-units.v1';

/** Shape stored in app_settings → commerce → payment.admob. Empty string = use fallback. */
export type AdMobUnitConfig = {
  bannerUnitId: string;
  interstitialUnitId: string;
  rewardedUnitId: string;
};

export const EMPTY_ADMOB_UNITS: AdMobUnitConfig = {
  bannerUnitId: '',
  interstitialUnitId: '',
  rewardedUnitId: '',
};

type Source = 'compiled' | 'database' | 'cache';

const FALLBACK: Record<AdKind, string> = { ...COMPILED_UNITS };
let active: Record<AdKind, string> = { ...FALLBACK };
let sources: Record<AdKind, Source> = { banner: 'compiled', interstitial: 'compiled', rewarded: 'compiled' };
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* a listener that throws must not break the others */
    }
  });
}

/** True when `raw` is a usable unit id. Also the admin-side validation. */
export function isAdUnitId(raw: unknown): raw is string {
  return typeof raw === 'string' && AD_UNIT_RE.test(raw.trim());
}

/** Trim + validate. '' for anything unusable, so '' keeps meaning "use the fallback". */
export function sanitizeAdUnitId(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return isAdUnitId(value) ? value : '';
}

/**
 * Apply the `payment.admob` block from the database. Returns the kinds that changed, so
 * callers (and tests) can prove a config push actually took effect.
 */
export function configureAdUnits(raw: Partial<Record<AdKind, string>> | null | undefined): AdKind[] {
  const next: Record<AdKind, string> = { ...FALLBACK };
  const nextSource: Record<AdKind, Source> = { banner: 'compiled', interstitial: 'compiled', rewarded: 'compiled' };
  (['banner', 'interstitial', 'rewarded'] as AdKind[]).forEach((kind) => {
    const value = sanitizeAdUnitId(raw?.[kind]);
    if (value) {
      next[kind] = value;
      nextSource[kind] = 'database';
    }
  });
  const changed = (['banner', 'interstitial', 'rewarded'] as AdKind[]).filter((k) => next[k] !== active[k]);
  active = next;
  sources = nextSource;
  if (changed.length) emit();
  return changed;
}

/**
 * Map the stored admin fields (`bannerUnitId` …) onto the internal keys, ignoring anything
 * invalid. Safe to call with a partial or absent object.
 */
export function applyAdMobConfig(config: Partial<AdMobUnitConfig> | null | undefined): AdKind[] {
  return configureAdUnits({
    banner: sanitizeAdUnitId(config?.bannerUnitId),
    interstitial: sanitizeAdUnitId(config?.interstitialUnitId),
    rewarded: sanitizeAdUnitId(config?.rewardedUnitId),
  });
}

export function getAdUnit(kind: AdKind): string {
  return active[kind];
}

/** 'compiled' = the DB has nothing usable for this format. */
export function getAdUnitSource(kind: AdKind): Source {
  return sources?.[kind] ?? 'compiled';
}

/** Hook for components: re-renders when a config push changes an id mid-session. */
export function useAdUnit(kind: AdKind): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => active[kind],
    () => FALLBACK[kind],
  );
}

/** Short label used by the Admin ads card: `pub-…/4502467616`. */
export function adUnitLabel(unitId: string): string {
  const m = /^ca-app-pub-\d+\/(\d+)$/.exec(unitId.trim());
  return m ? `pub-…/${m[1]}` : unitId;
}

/** Short label for a configured field: `pub-…/<empty>` when it is still a fallback. */
export function adUnitFieldLabel(unitId: string, compiled: string): string {
  if (!unitId) return `compiled default ${adUnitLabel(compiled)}`;
  return adUnitLabel(unitId);
}

let hydrated = false;

/**
 * Restore the last console-approved ids before the network answers, so a cold start never
 * requests a stale compiled unit again. Idempotent.
 */
export async function hydrateAdUnits(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<Record<AdKind, string>>;
    const next: Record<AdKind, string> = { ...FALLBACK };
    const nextSource: Record<AdKind, Source> = { banner: 'compiled', interstitial: 'compiled', rewarded: 'compiled' };
    (['banner', 'interstitial', 'rewarded'] as AdKind[]).forEach((kind) => {
      const value = sanitizeAdUnitId(parsed?.[kind]);
      if (value) {
        next[kind] = value;
        nextSource[kind] = 'cache';
      }
    });
    // Never overwrite a live database answer with an older cache.
    if (sources.banner === 'database' || sources.interstitial === 'database' || sources.rewarded === 'database') return;
    active = next;
    sources = nextSource;
    emit();
  } catch {
    /* no cache yet — compiled fallbacks stay in force */
  }
}

/** Persist what the console just gave us, for the next cold start. */
export async function rememberAdUnits(): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(active));
  } catch {
    /* storage failures must never block an ad */
  }
}
