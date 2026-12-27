import { supabase } from '@/lib/supabase';

/**
 * Job vacancies live in the EXISTING Supabase project inside the generic
 * app_sync_records table (collection_key = 'jobs'), read through the
 * existing list_app_sync_records RPC — signed-in members only.
 * No new tables, columns, or schema changes are made by this app.
 */
export type Job = {
  id: string;
  company: string;
  title: string;
  division: string;
  hq: string;
  state: string;
  exp: string;
  ctc: string;
  qual: string;
  posted: string;
  /** ISO timestamp of the sync record's creation — real posting date. */
  postedAt: string;
  desc: string;
  vacancies: number | null;
  verified: boolean;
  urgent: boolean;
  hot: boolean;
  type: string;
  contactPerson: string;
  phone: string;
  email: string;
  skills: string[];
  perks: string[];
  postedBy: string;
  postedByRole: string;
  /** Optional expiry — tolerated from payload if present, never required. */
  expiresAt: string;
};

type RawRow = {
  record_id?: string | null;
  payload?: Record<string, unknown> | null;
  created_at?: string | null;
};

const str = (value: unknown, fallback = ''): string => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
};

const strList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((item) => str(item)).filter(Boolean)
    : [];

const numOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && value.trim() && Number.isFinite(Number(value))
      ? Number(value)
      : null;

const bool = (value: unknown): boolean => value === true;

/** Maps one app_sync_records payload into the typed Job shape. */
export const normalizeJob = (
  payload: Record<string, unknown>,
  id: string,
  postedAt = '',
): Job => ({
  id: str(payload.id, id) || id,
  company: str(payload.company),
  title: str(payload.title),
  division: str(payload.division),
  hq: str(payload.hq),
  state: str(payload.state),
  exp: str(payload.exp),
  ctc: str(payload.ctc),
  qual: str(payload.qual),
  posted: str(payload.posted),
  postedAt,
  desc: str(payload.desc),
  vacancies: numOrNull(payload.vacancies),
  verified: bool(payload.verified),
  urgent: bool(payload.urgent),
  hot: bool(payload.hot),
  type: str(payload.type),
  contactPerson: str(payload.contactPerson),
  phone: str(payload.phone),
  email: str(payload.email),
  skills: strList(payload.skills),
  perks: strList(payload.perks),
  postedBy: str(payload.postedBy),
  postedByRole: str(payload.postedByRole),
  expiresAt: str(payload.expiresAt) || str(payload.expires_at),
});

/** Loads live vacancies for the signed-in member. */
export async function fetchJobs(): Promise<Job[]> {
  const { data, error } = await supabase.rpc('list_app_sync_records', {
    p_collection_key: 'jobs',
  });
  if (error) throw error;
  const rows = (data ?? []) as RawRow[];
  return rows
    .filter((row) => row && row.record_id)
    .map((row) => normalizeJob(row.payload ?? {}, row.record_id as string, str(row.created_at)));
}

export type JobFilters = {
  query: string;
  state: string;
  /** City / work HQ */
  hq: string;
  exp: string;
  /** Division / segment (Pharma, devices, OTA …) */
  division?: string;
  /** Employment type (Field MR, Desk job …) */
  type?: string;
  /** Salary bucket key — see SALARY_BUCKETS */
  salary?: string;
};

export const EMPTY_FILTERS: JobFilters = {
  query: '',
  state: '',
  hq: '',
  exp: '',
  division: '',
  type: '',
  salary: '',
};

/** CTC buckets, in LPA. '' = Any salary. */
export const SALARY_BUCKETS: { key: string; label: string; min: number; max: number }[] = [
  { key: 'lt3', label: 'Under ₹3 LPA', min: 0, max: 3 },
  { key: '3to6', label: '₹3 – 6 LPA', min: 3, max: 6 },
  { key: '6to12', label: '₹6 – 12 LPA', min: 6, max: 12 },
  { key: 'gt12', label: '₹12 LPA +', min: 12, max: Infinity },
];

/**
 * Convert a free-text CTC ("₹3-5 LPA", "35,000 per month", "5") into an LPA
 * range. Values >= 1000 are read as monthly ₹ and annualised. Non-numeric
 * values ("Negotiable", "Not disclosed") return null → treated as a wildcard.
 */
export const ctcLpaRange = (ctc: string): [number, number] | null => {
  const nums = (ctc.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
  if (nums.length === 0 || nums.some((n) => Number.isNaN(n) || n <= 0)) return null;
  const toLpa = (n: number) => (n >= 1000 ? (n * 12) / 100000 : n);
  const values = nums.map(toLpa);
  return [Math.min(...values), Math.max(...values)];
};

export const matchesSalaryBucket = (ctc: string, bucketKey: string): boolean => {
  const bucket = SALARY_BUCKETS.find((b) => b.key === bucketKey);
  if (!bucket) return true;
  const range = ctcLpaRange(ctc ?? '');
  if (!range) return true; // Negotiable / unspecified → never hidden by a salary filter
  return range[0] <= bucket.max && range[1] >= bucket.min;
};

/** Number of active (non-empty) filters, for the Filters pill badge. */
export const countActiveFilters = (filters: JobFilters): number =>
  (['state', 'hq', 'exp', 'division', 'type', 'salary'] as const).filter(
    (key) => String(filters[key] ?? '').trim() !== '',
  ).length;

/** Distinct sorted values of a field, for filter chip options. */
export const uniqueJobValues = (jobs: Job[], key: keyof Job): string[] => {
  const values = new Set<string>();
  jobs.forEach((job) => {
    const value = job[key];
    if (typeof value === 'string' && value.trim()) values.add(value.trim());
  });
  return Array.from(values).sort((a, b) => a.localeCompare(b));
};

/** Search across company, role, city/HQ and division + chip filters. */
export const filterJobs = (jobs: Job[], filters: JobFilters): Job[] => {
  const query = filters.query.trim().toLowerCase();
  return jobs.filter((job) => {
    if (filters.state && job.state !== filters.state) return false;
    if (filters.hq && job.hq !== filters.hq) return false;
    if (filters.exp && job.exp !== filters.exp) return false;
    if (filters.division && job.division !== filters.division) return false;
    if (filters.type && job.type !== filters.type) return false;
    if (filters.salary && !matchesSalaryBucket(job.ctc, filters.salary)) return false;
    if (!query) return true;
    const haystack = [job.company, job.title, job.hq, job.state, job.division]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
};

/**
 * Actual posted date in "26 Dec 2026" form — replaces the old relative
 * labels ("Just now", "2 hours ago") which were stale strings frozen at
 * posting time. Falls back to the raw label only when it is already an
 * absolute date.
 */
export const fmtPostedDate = (job: Pick<Job, 'postedAt' | 'posted'>): string => {
  if (job.postedAt) {
    const date = new Date(job.postedAt);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }
  const raw = (job.posted ?? '').trim();
  if (raw && !/just now|ago/i.test(raw)) return raw;
  return '';
};

/** Expiry date when the payload carries one; posted date otherwise. */
export const jobFreshnessBadge = (job: Job): { label: string; tone: 'new' | 'expiry' | 'plain' } => {
  if (job.expiresAt) {
    const date = new Date(job.expiresAt);
    if (!Number.isNaN(date.getTime())) {
      return { label: `Expires ${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`, tone: 'expiry' };
    }
  }
  const posted = fmtPostedDate(job);
  if (posted) return { label: posted, tone: 'plain' };
  return { label: 'Active', tone: 'plain' };
};

export const callUrl = (phone: string): string | null => {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? `tel:${digits}` : null;
};
