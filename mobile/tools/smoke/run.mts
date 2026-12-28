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
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const libDir = resolve(here, '../../src/lib');
const tmp = '/tmp/mr-smoke';
mkdirSync(tmp, { recursive: true });

/** Mirror a browser-only source file into Node by stubbing its native imports. */
const mirror = (file, replacements) => {
  let src = readFileSync(resolve(libDir, file), 'utf8');
  for (const [pattern, stub] of replacements) {
    if (!pattern.test(src)) throw new Error(`stub pattern not found in ${file}: ${pattern}`);
    src = src.replace(pattern, stub);
  }
  const out = resolve(tmp, file.replace(/\.ts$/, '.mts'));
  writeFileSync(out, src);
  return out;
};

const jobsPath = mirror('jobs.ts', [
  [/^import\s*\{[^}]*\}\s*from\s*'@\/lib\/supabase';?$/m, 'const supabase = null as unknown;'],
  // lib/format is pure TypeScript with no native imports — resolve it directly.
  [/'@\/lib\/format'/g, () => `'${resolve(libDir, 'format.ts')}'`],
]);
const supportPath = mirror('support.ts', [
  [/^import\s*\{[^}]*\}\s*from\s*'@\/lib\/supabase';?$/m, 'const supabase = null as unknown;'],
  [/^import\s*\{[^}]*\}\s*from\s*'@\/lib\/legal';?$/m, "const SUPPORT_EMAIL = 'admin@example.test';"],
  [/'@\/lib\/format'/g, () => `'${resolve(libDir, 'format.ts')}'`],
]);
const contactPath = mirror('contact.ts', [
  [
    /^import \{[^}]*\} from 'react-native';?$/m,
    "const Alert = { alert: () => undefined };" +
      " const Linking = { openURL: () => Promise.resolve() };" +
      " const Platform = { OS: 'web' };",
  ],
]);

const { profileStatus, seekerGaps } = await import(pathToFileURL(resolve(libDir, 'profile.ts')).href);
const { EMPTY_FILTERS, filterJobs, matchesSalaryBucket, countActiveFilters, ctcLpaRange, SALARY_BUCKETS } =
  await import(pathToFileURL(jobsPath).href);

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

const { formatStamp, formatDateOnly, formatDayMonth } = await import(pathToFileURL(resolve(libDir, 'format.ts')).href);
const { ticketStamp } = await import(pathToFileURL(supportPath).href);
const {
  APP_URL,
  bestEmail,
  bestMobile,
  greetSir,
  isValidMobile,
  mailtoUrl,
  mobileDigits,
  SUPPORT_EMAIL,
  recruiterToCandidateMessage,
  seekerToAdminMessage,
  seekerToAdminSubject,
  seekerToHrMessage,
  telUrl,
  waUrl,
} = await import(pathToFileURL(contactPath).href);

// ── item 6 · one 12-hour stamp for every screen ───────────────────────────
console.log('\u2014 shared 12-hour stamp (items 4/6)');
// The sandbox runs UTC, so the ISO hour maps straight through.
ok('renders "27 Dec 2026, 08:30 AM" exactly', formatStamp('2026-12-27T08:30:00.000Z') === '27 Dec 2026, 08:30 AM', JSON.stringify(formatStamp('2026-12-27T08:30:00.000Z')));
ok('afternoon prints PM, zero-padded', formatStamp('2026-12-27T14:05:00.000Z') === '27 Dec 2026, 02:05 PM', JSON.stringify(formatStamp('2026-12-27T14:05:00.000Z')));
ok('midnight prints 12 AM, not 00', formatStamp('2026-12-27T00:30:00.000Z') === '27 Dec 2026, 12:30 AM', JSON.stringify(formatStamp('2026-12-27T00:30:00.000Z')));
ok('noon prints 12 PM', formatStamp('2026-12-27T12:00:00.000Z') === '27 Dec 2026, 12:00 PM', JSON.stringify(formatStamp('2026-12-27T12:00:00.000Z')));
ok('bad input yields empty string', formatStamp('nope') === '' && formatStamp(undefined) === '');
ok('date-only variant has no clock', /^\d{2} \w{3} \d{4}$/.test(formatDateOnly('2026-12-27T08:30:00.000Z')), formatDateOnly('2026-12-27T08:30:00.000Z'));
ok('applied-jobs imports the shared stamp', readFileSync(resolve(here, '../../src/app/applied-jobs.tsx'), 'utf8').includes("formatStamp as fmtDate"));
ok('my-tickets renders dates through ticketStamp', readFileSync(resolve(here, '../../src/app/my-tickets.tsx'), 'utf8').includes('ticketStamp'));
// No screen may hand-roll a date again: locale-dependent output is what made the
// same ticket print two different ways. Allowed: the formatter itself, the
// rupee grouping in commerce, and the local YYYY-MM-DD key in reveal.
const strays = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) { walk(full); continue; }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (['lib/format.ts', 'lib/commerce.ts', 'lib/reveal.ts'].some((ok0) => full.endsWith(ok0))) continue;
    if (/toLocale(String|DateString|TimeString)/.test(readFileSync(full, 'utf8'))) strays.push(full.replace(resolve(here, '../..') + '/', ''));
  }
};
walk(resolve(here, '../../src'));
ok('no hand-rolled date formatting outside lib/format', strays.length === 0, strays.join(', '));
ok('stamp renders identically for a date-only input with time', formatStamp('2026-06-05T09:05:00.000Z') === '05 Jun 2026, 09:05 AM', formatStamp('2026-06-05T09:05:00.000Z'));
ok('compact badge skips the year', formatDayMonth('2026-06-05T09:05:00.000Z') === '5 Jun', formatDayMonth('2026-06-05T09:05:00.000Z'));

// ── items 2/4/5 · shared reach helpers ───────────────────────────────────
console.log('\u2014 shared contact / message library (items 2, 4, 5)');
ok('strips +91 and separators', mobileDigits('+91 98765-43210') === '9876543210', mobileDigits('+91 98765-43210'));
ok('strips leading 0', mobileDigits('09876543210') === '9876543210');
ok('short number is invalid', isValidMobile('987654321') === false);
ok('tel url is E.164-ish', telUrl('+91 98765-43210') === 'tel:+919876543210', telUrl('+91 98765-43210'));
ok('wa url carries the 10 digits once', waUrl('0 98765 43210', 'hi') === 'https://wa.me/919876543210?text=hi', waUrl('0 98765 43210', 'hi'));
ok('mailto encodes subject + body', mailtoUrl('a@b.co', 'Hi there', 'Line 1\nLine 2') === 'mailto:a@b.co?subject=Hi%20there&body=Line%201%0ALine%202', mailtoUrl('a@b.co', 'Hi there', 'Line 1\nLine 2'));
ok('bestMobile prefers the first valid value', bestMobile('', 'bad', '+91 9876543210') === '9876543210');
ok('bestEmail needs a real address', bestEmail('nope', ' a@b.co ') === 'a@b.co', bestEmail('nope', ' a@b.co '));
const hr = seekerToHrMessage({ contactPerson: 'Ramesh', jobTitle: 'MR', company: 'Cipla', candidateName: 'Ravi' });
ok('seeker→HR greets the contact respectfully (Name + Sir)', hr.startsWith('Dear Ramesh Sir,'), hr.slice(0, 24));
ok('seeker→HR has no "Hi" opener', !hr.startsWith('Hi'));
ok('seeker→HR names the job + app + link', hr.includes('MR') && hr.includes('Cipla') && hr.includes(APP_URL), hr.slice(0, 80));
const hrGeneric = seekerToHrMessage({ jobTitle: 'MR' });
ok('unknown contact falls back to Dear Sir/Madam,', hrGeneric.startsWith('Dear Sir/Madam,'), hrGeneric.slice(0, 24));
ok('name already ending in Sir is not doubled', greetSir('Santhosh Sir') === 'Dear Santhosh Sir,', greetSir('Santhosh Sir'));
ok('blank / whitespace name → Dear Sir/Madam,', greetSir('   ') === 'Dear Sir/Madam,' && greetSir(null) === 'Dear Sir/Madam,');
const rc = recruiterToCandidateMessage({
  candidateName: 'BHARATHI', recruiterName: 'Divakar', company: 'Nutrova',
  jobTitle: 'ASM', location: 'Bengaluru', salary: '₹6-8 LPA', jobUrl: APP_URL + '/job/x',
});
ok('recruiter→candidate greets the candidate by name', rc.startsWith('Dear BHARATHI,'), rc.slice(0, 24));
ok('recruiter→candidate includes job title', rc.includes('ASM'));
ok('recruiter→candidate includes salary + location', rc.includes('₹6-8 LPA') && rc.includes('Bengaluru'));
ok('recruiter→candidate includes app name', rc.includes('Pharma Jobs Sales'));
ok('recruiter→candidate includes app link', rc.includes(APP_URL), rc.slice(-60));
// Recruiter→candidate and Admin→member must not assume gender, so only
// seeker→employer appends "Sir".
ok('recruiter→candidate keeps the neutral greeting', rc.startsWith('Dear BHARATHI,') && !rc.includes('Sir,'), rc.slice(0, 20));
ok('recruiter→candidate omits empty fields', !recruiterToCandidateMessage({ candidateName: 'X' }).includes('• Salary:'));
const mail = mailtoUrl('x@y.z', 's', recruiterToCandidateMessage({ candidateName: 'BHARATHI' }));
ok('email body survives url encoding', decodeURIComponent(mail.split('body=')[1]).includes('Dear BHARATHI,'));

// ── follow-up · ticket reply must reach Admin, in the member's own voice ──
console.log('\u2014 ticket follow-up (reply to Admin)');
ok('support inbox is the live admin address', SUPPORT_EMAIL === 'akhildivakara@gmail.com', SUPPORT_EMAIL);
// exactly one definition of the address: legal.ts re-exports it, admin screens import it
const emailDefs = [];
const scanDefs = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, e.name);
    if (e.isDirectory()) { scanDefs(full); continue; }
    if (!/\.(ts|tsx)$/.test(e.name)) continue;
    if (/SUPPORT_EMAIL\s*=\s*'/.test(readFileSync(full, 'utf8'))) emailDefs.push(full.replace(resolve(here, '../..') + '/', ''));
  }
};
scanDefs(resolve(here, '../../src'));
ok('SUPPORT_EMAIL is defined in exactly one file', emailDefs.length === 1, emailDefs.join(', '));
const sa = seekerToAdminMessage({
  name: 'BHARATHI DIVAKAR', mobile: '9573070385', email: 'mglover961994@gmail.com',
  ticketNo: 'MR-SUP-2026-069722', subject: 'Login issue', status: 'In Progress',
  details: 'Cannot open the dashboard.', role: 'seeker',
});
ok('member→Admin opens with Dear Admin Team,', sa.startsWith('Dear Admin Team,'), sa.slice(0, 22));
ok('member→Admin quotes the ticket number', sa.includes('MR-SUP-2026-069722'));
ok('member→Admin is written as a request, not an admin memo', !/An Admin has been notified|regarding your support ticket/i.test(sa), sa.slice(0, 60));
ok('member→Admin subject says follow-up from member', /follow-up from member/i.test(seekerToAdminSubject('MR-SUP-2026-069722')), seekerToAdminSubject('MR-SUP-2026-069722'));
ok('member→Admin includes name + mobile for identification', sa.includes('BHARATHI DIVAKAR') && sa.includes('9573070385'));
// the reported bug: the sheet used the member's OWN email as the recipient
const ticketsSrc = readFileSync(resolve(here, '../../src/app/my-tickets.tsx'), 'utf8');
// strip comments so the assertion reads the arguments, not the prose
const noComments = ticketsSrc.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const toAdmin = (noComments.match(/sendEmail\(\s*SUPPORT_EMAIL\s*,/g) ?? []).length;
const anyEmailCall = (noComments.match(/sendEmail\(/g) ?? []).length;
ok('every mailto in the screen goes to the Admin inbox', anyEmailCall > 0 && toAdmin === anyEmailCall, `${toAdmin}/${anyEmailCall}`);
ok('no ticket action posts to the member\'s own address', !/sendEmail\(\s*openTicket\.email/.test(ticketsSrc) && !/openTicket\.email \|\| ''/.test(ticketsSrc));
ok('ticket sheet does not reuse the Admin template', !ticketsSrc.includes('adminFollowupMessage'));
// ticket dates: ISO first, with a fallback for rows saved as display text
const supportSrc = readFileSync(resolve(libDir, 'support.ts'), 'utf8');
ok('tickets store a machine timestamp', supportSrc.includes('createdAtIso: new Date().toISOString()'));
ok('tickets sort by the stored instant, not by text', /sort\(\(a, b\) => \(b\.createdAtIso/.test(supportSrc));
const stampOf = { createdAt: '27 Dec 2026, 06:30 PM', createdAtIso: '2026-12-27T18:30:00.000Z' };
ok('ticketStamp formats the ISO field', ticketStamp(stampOf, 'created') === '27 Dec 2026, 06:30 PM', ticketStamp(stampOf, 'created'));
ok('legacy display-only row still shows a date', ticketStamp({ createdAt: '27 Dec 2026, 06:30 PM' }, 'created') === '27 Dec 2026, 06:30 PM', ticketStamp({ createdAt: '27 Dec 2026, 06:30 PM' }, 'created'));
ok('a missing stamp is empty, never "undefined"', ticketStamp({}, 'updated') === '');
ok('ticket sheet clears the system navigation bar', ticketsSrc.includes('useSafeAreaInsets') && /paddingBottom: 12 \+ Math\.max\(insets\.bottom, 8\)/.test(ticketsSrc));
// ── application message: only the details the employer wants ──────────────
console.log('\u2014 application message content');
const jobSrc = readFileSync(resolve(here, '../../src/app/job/[id].tsx'), 'utf8');
const bStart = jobSrc.indexOf('const buildApplicationMessage');
const builder = jobSrc.slice(bStart, jobSrc.indexOf('const markApplied'));
ok('application builder found', bStart > 0 && builder.includes('lines.push'));
ok('application opens with the respectful greeting', builder.includes('greetSir(job.contactPerson)'));
for (const dropped of ['Current:', 'Preferred HQ:', 'Two-wheeler:', 'Languages:']) {
  ok(`application omits "${dropped.replace(':', '')}"`, !builder.includes(dropped));
}
for (const kept of ['Name:', 'Mobile:', 'Email:', 'Applied role:', 'Experience:', 'Location:', 'Qualification']) {
  ok(`application still includes "${kept.replace(':', '')}"`, builder.includes(kept));
}
ok('those fields still live in My Profile', readFileSync(resolve(here, '../../src/app/my-profile.tsx'), 'utf8').includes('Preferred HQ / work location'));
ok('recruiter candidate view still shows vehicle + languages', readFileSync(resolve(here, '../../src/app/candidates.tsx'), 'utf8').includes('Two-Wheeler'));

const feedSrc = readFileSync(resolve(here, '../../src/app/(tabs)/index.tsx'), 'utf8');
ok('filter sheet clears the system navigation bar', feedSrc.includes('useSafeAreaInsets') && /paddingBottom: 20 \+ Math\.max\(insets\.bottom, 8\)/.test(feedSrc));

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
