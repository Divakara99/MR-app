/**
 * One timestamp format for every member-facing screen.
 *
 * The app is required to show applied / ticket times as
 * `27 Dec 2026, 08:30 AM` — a 12-hour stamp with a padded hour. That rule used
 * to live in three private copies (`applied-jobs`, `my-tickets`, and the admin
 * lists), which is exactly how a screen ends up quietly printing `14:05`.
 * Formatting the parts explicitly — instead of trusting a locale's dayPeriod
 * spelling — keeps it identical on web, iOS and Android.
 */

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const pad = (value: string | number): string => String(value).padStart(2, '0');

const parts = (iso?: string | null): Date | null => {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
};

const dayPart = (date: Date): { month: string; day: string; year: string } => ({
  day: pad(date.getDate()),
  month: MONTHS[date.getMonth()],
  year: String(date.getFullYear()),
});

/** `27 Dec 2026, 08:30 AM` (returns '' for a missing / invalid timestamp). */
export const formatStamp = (iso?: string | null, timeZone?: string): string => {
  const base = parts(iso);
  if (!base) return '';
  const source = timeZone ? shift(String(iso), timeZone) : base;
  const { day, month, year } = dayPart(source);
  const hours24 = source.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hour12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${day} ${month} ${year}, ${pad(hour12)}:${pad(source.getMinutes())} ${period}`;
};

/** `27 Dec 2026` — same calendar style, no clock. */
export const formatDateOnly = (iso?: string | null): string => {
  const date = parts(iso);
  if (!date) return '';
  const { day, month, year } = dayPart(date);
  return `${day} ${month} ${year}`;
};

/**
 * Render an instant as if it were in another zone (used for IST-authored
 * records shown to members anywhere in the world). Implemented by shifting the
 * instant by the zone's own offset, so it stays correct across DST-free India.
 */
const shift = (iso: string, timeZone: string): Date => {
  const naive = new Date(iso);
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(naive);
  const get = (type: string) => Number(formatted.find((p) => p.type === type)?.value ?? 0);
  return new Date(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
};

/** Day + month only, e.g. "27 Dec" — the compact form expiry badges use. */
export const formatDayMonth = (iso?: string | null): string => {
  const date = parts(iso);
  if (!date) return '';
  // Day is deliberately not zero-padded here — this is the compact badge form.
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
};
