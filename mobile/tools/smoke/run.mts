/**
 * Offline smoke test for the pure logic behind the app screens.
 *
 *   node mobile/tools/smoke/run.mts
 *
 * It exercises the REAL source files (no copies to keep in sync):
 *   • src/lib/profile.ts  — seeker profile completeness (item 5)
 *   • src/lib/jobs.ts     — feed filters incl. Salary + Job Type (item 8)
 *   • src/app/applied-jobs.tsx — the 12-hour "27 Dec 2026, 08:30 AM" stamp (item 6)
 *
 * src/lib/jobs.ts imports the Supabase client, which cannot load outside the
 * bundler, so it is mirrored to a temp file with that one import stubbed.
 * Exits non-zero on any failed assertion.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const libDir = resolve(here, '../../src/lib');
const tmp = '/tmp/mr-smoke';
mkdirSync(tmp, { recursive: true });

// ── stub the Supabase client out of jobs.ts ────────────────────────────────
const jobsSrc = readFileSync(resolve(libDir, 'jobs.ts'), 'utf8').replace(
  /^import\s*\{[^}]*\}\s*from\s*'@\/lib\/supabase';?$/m,
  'const supabase = null as unknown;',
);
writeFileSync(resolve(tmp, 'jobs.mts'), jobsSrc);

const { profileStatus, seekerGaps } = await import(pathToFileURL(resolve(libDir, 'profile.ts')).href);
const { EMPTY_FILTERS, filterJobs, matchesSalaryBucket, countActiveFilters, ctcLpaRange, SALARY_BUCKETS } =
  await import(pathToFileURL(resolve(tmp, 'jobs.mts')).href);

let pass = 0;
let fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) {
    pass += 1;
    console.log(`  \u2705 ${name}`);
  } else {
    fail += 1;
    console.log(`  \u274c ${name} ${extra}`);
  }
};

// ── item 5 · profile completeness ──────────────────────────────────────────
console.log('\u2014 profile completeness engine (item 5)');
const account = { name: 'Ravi', mobile: '9812345678', email: 'r@a.com' };

const empty = profileStatus({}, account);
ok('empty profile is blocking', !empty.complete);
ok(
  'empty lists the required gaps in order',
  empty.blockingGaps.map((g) => g.key).join(',') === 'experienceType,desiredRole,location,state,education',
  empty.blockingGaps.map((g) => g.key).join(','),
);
ok('empty profile percent is low', empty.percent <= 40, String(empty.percent));

const full = profileStatus(
  {
    experienceType: 'experienced',
    desiredRole: 'MR',
    city: 'Bengaluru',
    state: 'Karnataka',
    education: [{ level: 'Degree', college: 'X', year: '2020', percentage: '60' }],
    currentCompany: 'Cipla',
    currentRole: 'MR',
    expectedPackage: '4L',
    noticePeriod: '30 days',
  },
  account,
);
ok('complete profile passes the gate', full.complete, JSON.stringify(full.blockingGaps));
ok('percent = 100 when all fields filled', full.percent === 100, String(full.percent));
ok('no optional nag left on a full profile', full.optionalGaps.length === 0, JSON.stringify(full.optionalGaps));

const keysOf = (s) => [...s.blockingGaps, ...s.optionalGaps].map((g) => g.key);
ok('resume is NOT collected or required anywhere', !keysOf(empty).includes('resume'));
ok('resume is not even mentioned in the gaps', !JSON.stringify([...empty.blockingGaps, ...empty.optionalGaps]).toLowerCase().includes('resume'));

const fresher = profileStatus(
  { experienceType: 'fresher', desiredRole: 'MR', city: 'B', state: 'K', education: [{ level: '12th', college: 'Y', year: '2024', percentage: '80' }] },
  account,
);
ok('fresher must add passing year', fresher.blockingGaps.some((g) => g.key === 'passingYear'));

const experienced = profileStatus(
  { experienceType: 'experienced', desiredRole: 'MR', city: 'B', state: 'K', education: [{ level: 'Degree', college: 'Y', year: '2020', percentage: '60' }] },
  account,
);
ok('experienced must add company + role', experienced.blockingGaps.filter((g) => g.key.startsWith('current')).length === 2);

ok(
  'qualification alone satisfies education',
  !profileStatus(
    { experienceType: 'fresher', passingYear: '2025', desiredRole: 'MR', city: 'B', state: 'K', qualification: 'B.Sc' },
    account,
  ).blockingGaps.some((g) => g.key === 'education'),
);
ok('short name blocks', seekerGaps({}, { name: 'R', mobile: '9812345678', email: 'a@b.c' }).some((g) => g.key === 'name' && g.blocking));
ok('bad mobile blocks', seekerGaps({}, { name: 'Ravi', mobile: '12345', email: 'a@b.c' }).some((g) => g.key === 'mobile' && g.blocking));
ok(
  'optional fields never block',
  profileStatus(
    { experienceType: 'fresher', passingYear: '2025', desiredRole: 'MR', city: 'B', state: 'K', qualification: 'B.Sc' },
    account,
  ).complete,
);

// ── item 8 · feed filters ─────────────────────────────────────────────────
console.log('\u2014 job filters incl. Salary / Job Type (item 8)');
const base = {
  posted: '', postedAt: '', qual: '', desc: '', vacancies: null, verified: true,
  urgent: false, hot: false, contactPerson: '', phone: '', email: '',
  skills: [], perks: [], postedBy: '', postedByRole: '', expiresAt: '',
};
const jobs = [
  { id: '1', company: 'Cipla', title: 'MR', hq: 'Bengaluru', state: 'Karnataka', division: 'Pharma', exp: '0-2 yrs', ctc: '\u20B93-5 LPA', type: 'Field MR', ...base },
  { id: '2', company: 'Sun', title: 'ASM', hq: 'Mumbai', state: 'Maharashtra', division: 'Pharma', exp: '3-5 yrs', ctc: '\u20B912 LPA', type: 'Desk Job', ...base },
  { id: '3', company: 'Meditab', title: 'MR', hq: 'Bengaluru', state: 'Karnataka', division: 'Devices', exp: '0-2 yrs', ctc: 'Negotiable', type: 'Field MR', ...base },
];
ok('no filters \u2192 every job', filterJobs(jobs, EMPTY_FILTERS).length === 3);
ok('state filter', filterJobs(jobs, { ...EMPTY_FILTERS, state: 'Karnataka' }).length === 2);
ok('city filter', filterJobs(jobs, { ...EMPTY_FILTERS, hq: 'Mumbai' }).length === 1);
ok('category filter', filterJobs(jobs, { ...EMPTY_FILTERS, division: 'Devices' }).length === 1);
ok('experience filter', filterJobs(jobs, { ...EMPTY_FILTERS, exp: '0-2 yrs' }).length === 2);
ok('job type filter', filterJobs(jobs, { ...EMPTY_FILTERS, type: 'Desk Job' }).length === 1);
ok('salary bucket 3to6 keeps 3-5 LPA + Negotiable', filterJobs(jobs, { ...EMPTY_FILTERS, salary: '3to6' }).map((j) => j.id).join(',') === '1,3', filterJobs(jobs, { ...EMPTY_FILTERS, salary: '3to6' }).map((j) => j.id).join(','));
ok('salary bucket gt12 keeps 12 LPA + Negotiable', filterJobs(jobs, { ...EMPTY_FILTERS, salary: 'gt12' }).map((j) => j.id).join(',') === '2,3', filterJobs(jobs, { ...EMPTY_FILTERS, salary: 'gt12' }).map((j) => j.id).join(','));
ok('salary bucket lt3 drops 12 LPA', filterJobs(jobs, { ...EMPTY_FILTERS, salary: 'lt3' }).map((j) => j.id).join(',') === '1,3');
ok('combined filters intersect', filterJobs(jobs, { ...EMPTY_FILTERS, state: 'Karnataka', type: 'Field MR', salary: '3to6' }).length === 2);
ok('ctcLpaRange parses "\u20B93-5 LPA"', JSON.stringify(ctcLpaRange('\u20B93-5 LPA')) === '[3,5]', JSON.stringify(ctcLpaRange('\u20B93-5 LPA')));
ok('ctcLpaRange parses monthly "\u20B935,000 / month"', JSON.stringify(ctcLpaRange('\u20B935,000 per month')) === '[4.2,4.2]', JSON.stringify(ctcLpaRange('35,000 per month')));
ok('ctcLpaRange parses plain "5 LPA"', JSON.stringify(ctcLpaRange('5 LPA')) === '[5,5]', JSON.stringify(ctcLpaRange('5 LPA')));
ok('ctcLpaRange returns null for "Negotiable"', ctcLpaRange('Negotiable') === null, String(ctcLpaRange('Negotiable')));
ok('"Negotiable" is a wildcard (never hidden by salary)', matchesSalaryBucket('Negotiable', SALARY_BUCKETS[0]));
ok('empty / unknown ctc is a wildcard too', matchesSalaryBucket('', SALARY_BUCKETS[3]));
ok('unknown bucket key never hides a job', matchesSalaryBucket('\u20B92 LPA', 'nope') === true);
ok('active filter count', countActiveFilters({ ...EMPTY_FILTERS, state: 'Karnataka', salary: '3to6' }) === 2, String(countActiveFilters({ ...EMPTY_FILTERS, state: 'Karnataka', salary: '3to6' })));
ok('empty filters count 0', countActiveFilters(EMPTY_FILTERS) === 0);
ok('salary buckets offered', SALARY_BUCKETS.length === 4, String(SALARY_BUCKETS.length));
ok('query search still works', filterJobs(jobs, { ...EMPTY_FILTERS, query: 'cipla' }).length === 1);

// ── item 6 · 12-hour applied stamp ────────────────────────────────────────
console.log('\u2014 applied-jobs 12-hour stamp (item 6)');
const src = readFileSync(resolve(here, '../../src/app/applied-jobs.tsx'), 'utf8');
const fnMatch = src.match(/^const fmtDate = \([\s\S]*?\n\};$/m);
ok('fmtDate found in applied-jobs.tsx', Boolean(fnMatch));
if (fnMatch) {
  const body = fnMatch[0]
    .replace(/^const fmtDate = /, '')
    .replace(/\(iso\?: string\): string =>/, '(iso) =>')
    .replace(/;$/, '');
  const fmtDate = new Function(`return (${body})`)();
  // The sandbox runs UTC, so the ISO hour maps straight through.
  const out = fmtDate('2026-12-27T08:30:00.000Z');
  ok('renders "27 Dec 2026, 08:30 AM" exactly', out === '27 Dec 2026, 08:30 AM', JSON.stringify(out));
  ok('afternoon prints PM, zero-padded', fmtDate('2026-12-27T14:05:00.000Z') === '27 Dec 2026, 02:05 PM', JSON.stringify(fmtDate('2026-12-27T14:05:00.000Z')));
  ok('midnight prints 12 AM, not 00', fmtDate('2026-12-27T00:30:00.000Z') === '27 Dec 2026, 12:30 AM', JSON.stringify(fmtDate('2026-12-27T00:30:00.000Z')));
  ok('bad input yields empty string', fmtDate('nope') === '' && fmtDate(undefined) === '');
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
