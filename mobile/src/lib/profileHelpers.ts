// Job Seeker Profile helpers — experience durations, DOB/age labels,
// education ordering, and the option lists used by the My Profile screen.

export const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const GENDERS = ['Male', 'Female', 'Other'] as const;
export const MARITAL_STATUSES = ['Single', 'Married', 'Divorced', 'Widowed'] as const;
export const LANGUAGES = [
  'Kannada', 'Telugu', 'English', 'Hindi', 'Tamil', 'Malayalam',
  'Marathi', 'Bengali', 'Gujarati', 'Odia', 'Punjabi',
] as const;

export type EducationEntry = {
  degree: string;
  institution: string;
  board: string;
  year: string;
  percentage: string;
};

export type WorkEntry = {
  company_name: string;
  role: string;
  division: string;
  hq: string;
  start_date: string; // YYYY-MM
  end_date: string | null; // YYYY-MM — null while is_current
  is_current: boolean;
};

/** Whole months from start (YYYY-MM) to end (YYYY-MM) or, when end is null, to now. */
export function monthsBetween(start: string, end?: string | null): number {
  const [sy, sm] = start.split('-').map(Number);
  if (!sy || !sm) return 0;
  let ey: number;
  let em: number;
  if (end) {
    const [y, m] = end.split('-').map(Number);
    if (!y || !m) return 0;
    ey = y;
    em = m;
  } else {
    const now = new Date();
    ey = now.getFullYear();
    em = now.getMonth() + 1;
  }
  return Math.max(0, (ey - sy) * 12 + (em - sm));
}

/** "2 yrs 9 mos" / "5 mos" style duration label. */
export function formatDuration(months: number): string {
  if (months <= 0) return '0 mos';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y && m) return `${y} yr${y > 1 ? 's' : ''} ${m} mo${m > 1 ? 's' : ''}`;
  if (y) return `${y} yr${y > 1 ? 's' : ''}`;
  return `${m} mo${m > 1 ? 's' : ''}`;
}

/** Sum of every company's duration — the Total Experience badge. */
export function totalWorkMonths(entries: WorkEntry[]): number {
  return entries.reduce(
    (sum, e) => sum + monthsBetween(e.start_date, e.is_current ? null : e.end_date),
    0,
  );
}

/** "Jan 2023" label for a YYYY-MM value. */
export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return '—';
  return `${MONTHS[m - 1]} ${y}`;
}

/** Strict YYYY-MM-DD parse; rejects impossible or future dates. Returns null when invalid. */
export function parseIsoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1940) return null;
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  const now = new Date();
  now.setHours(23, 59, 59, 999);
  if (date > now) return null;
  return date;
}

/** "29 Jul 1994 • 32 yrs" — null when the value isn't a valid date. */
export function formatDobLabel(iso: string): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) {
    age -= 1;
  }
  if (age < 0) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} • ${age} yr${age === 1 ? '' : 's'}`;
}

/** Newest-first year options for selects (current year back `back` years). */
export function yearOptions(back = 30): string[] {
  const now = new Date().getFullYear();
  return Array.from({ length: back + 1 }, (_, i) => String(now - i));
}

/** Tier for "highest qualification first": Degree/professional > 12th > 10th. */
function educationRank(e: EducationEntry): number {
  const s = `${e.degree} ${e.institution}`.toLowerCase();
  if (/(phd|doctorate|mba|m\.?tech|m\.?sc|m\.?pharm|master|post ?grad|b\.?tech|b\.?pharm|b\.?sc|b\.?com|b\.?a\b|degree|graduat|bachelor|diploma|polytechnic|iti\b)/.test(s)) {
    return 3;
  }
  if (/(12|puc|intermediate|higher secondary|plus two|\+2)/.test(s)) return 2;
  if (/(10|sslc|secondary school|matric)/.test(s)) return 1;
  return 2;
}

/** Highest qualification first; ties break on the most recent passing year. */
export function sortEducation(list: EducationEntry[]): EducationEntry[] {
  return [...list].sort((a, b) => {
    const rank = educationRank(b) - educationRank(a);
    if (rank !== 0) return rank;
    return (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0);
  });
}
