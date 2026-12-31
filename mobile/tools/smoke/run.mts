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

const { profileStatus, seekerGaps, missingRequiredLabels, latestEducationYear, pickSeekerAccount } =
  await import(pathToFileURL(resolve(libDir, 'profile.ts')).href);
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
// Owner-reported bug: the Profile screen only ever asks for the pass-out year INSIDE an
// Education entry, so an entry that carries one IS a filled answer. (This assertion used
// to demand a second, separate field that nothing in the app ever collected.)
ok('fresher with a pass-out year inside Education is not nagged for it again', !fresher.blockingGaps.some((g) => g.key === 'passingYear'), JSON.stringify(fresher.blockingGaps.map((g) => g.key)));
ok('fresher with no year anywhere must still add one', profileStatus(
  { experienceType: 'fresher', desiredRole: 'MR', city: 'B', state: 'K', education: [{ level: '12th', college: 'Y', percentage: '80' }] },
  account,
).blockingGaps.some((g) => g.key === 'passingYear'));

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
  adminToCandidateMessage,
  adminToCandidateSubject,
  adminToRecruiterMessage,
  adminToRecruiterSubject,
  greetRespectful,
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
ok('ticket sheet clears the system navigation bar', /paddingBottom: sheetBottomRoom\(insets\.bottom, 10\)/.test(ticketsSrc));
// ── this round: headings, cancel-request, admin profile panel ─────────────
console.log('\u2014 recruiter headings + cancel request + admin profile panel');
const approvalsSrc = readFileSync(resolve(here, '../../src/app/admin/approvals.tsx'), 'utf8');
const candSrc = readFileSync(resolve(here, '../../src/app/candidates.tsx'), 'utf8');
const reqSrc = readFileSync(resolve(here, '../../src/app/recruiter-contact-requests.tsx'), 'utf8');
ok('recruiter candidate heading is not truncated', /<Text style=\{styles\.code\}>Candidate \{c\.code\}<\/Text>/.test(candSrc));
ok('recruiter candidate sub-line is not truncated', /<Text style=\{styles\.codeSub\}>/.test(candSrc));
ok('experience tag shrinks instead of cutting the ID', candSrc.includes('paddingVertical: 4, flexShrink: 0'));
ok('contact-request heading keeps the full ID', /<Text style=\{styles\.code\}>Candidate \{row\.candidate_code\}<\/Text>/.test(reqSrc));
// cancel
const reqLibSrc = readFileSync(resolve(libDir, 'contactRequests.ts'), 'utf8');
ok('cancel clears the local requested mirror too', reqSrc.includes('clearCandidateRequested(row.candidate_id)'));
ok('local mirror handles both id shapes', reqLibSrc.includes('supabase-') && reqLibSrc.includes('aliases'));
ok('Candidates tab reads/writes the same helper', candSrc.includes('readRequestedIds()') && candSrc.includes('markCandidateRequested(candidate.id)') && !candSrc.includes('AsyncStorage'));
ok('one local key for requested candidates', (reqLibSrc.match(/pjs_requested_candidates/g) ?? []).length === 1 && !candSrc.includes('pjs_requested_candidates'));
ok('recruiter can cancel a pending request', reqSrc.includes('confirmCancel') && reqSrc.includes('✕ Cancel this request'));
ok('cancel uses the owner-scoped delete RPC', reqSrc.includes("p_collection_key: 'contact_requests'") && reqSrc.includes('delete_app_sync_record'));
ok('cancel is limited to pending requests', reqSrc.includes("row.request_status === 'pending'"));
ok('cancel asks before deleting', reqSrc.includes('Cancel this contact request?') && reqSrc.includes('destructive'));
ok('cancel shows progress + refuses silent failure', reqSrc.includes('Withdrawing…') && reqSrc.includes('did not accept the cancellation'));
// admin collapsible profile
ok('admin card has a collapsible candidate profile', approvalsSrc.includes('Candidate full details') && approvalsSrc.includes('setOpenProfiles'));
ok('collapsed line summarizes the profile', approvalsSrc.includes('profileSummary(req.profile ?? {})'));
for (const group of ['CANDIDATE', 'WHAT THEY WANT', 'CURRENT PROFILE', 'EDUCATION', 'THEIR OWN WORDS']) {
  ok(`profile panel renders ${group}`, approvalsSrc.includes(`title="${group}"`) || (group === 'EDUCATION' && approvalsSrc.includes('EDUCATION')));
}
ok('panel states what approval actually shares', /Approving sends this candidate&apos;s name, mobile and email/.test(approvalsSrc));
ok('admin card heading is not truncated', /<Text style=\{styles\.cardTitle\}>Candidate \{req\.candidate_code/.test(approvalsSrc));
ok('admin row keeps education for the panel', /education\?: \{ level\?: string/.test(approvalsSrc));
ok('detail rows skip empty values', /value\?: string \| null \}\) =>\s*\n\s*value && String\(value\)\.trim\(\)/.test(approvalsSrc));

// ── admin approval: the four prefilled reach messages ─────────────────────
console.log('\u2014 admin approval reach messages');
const cand = {
  name: 'BHARATHI DIVAKAR', mobile: '9573070385', whatsapp: '9573070385',
  email: 'mglover961994@gmail.com', gender: 'Male', currentRole: 'Fresher',
  qualification: 'B.Sc', totalExperience: 'Fresher (0 years)', city: 'Bangalore', state: 'Karnataka',
};
const reqMeta = { recruiterName: 'divakar', candidateCode: 'MR-2026-2170', requestedAt: '27 Dec 2026, 8:03 am' };
const recApproved = adminToRecruiterMessage({ ...reqMeta, status: 'approved', candidate: cand });
ok('approved → recruiter gets the candidate NAME', recApproved.includes('BHARATHI DIVAKAR'));
ok('approved → recruiter gets the candidate MOBILE', recApproved.includes('9573070385'));
ok('approved → recruiter gets the candidate EMAIL', recApproved.includes('mglover961994@gmail.com'));
ok('approved → recruiter told it is APPROVED', /APPROVED/.test(recApproved));
ok('approved → recruiter gets conduct + no-bulk-message note', recApproved.includes('bulk groups') && recApproved.includes('this candidate request only'));
ok('approved → recruiter subject names the app + code', adminToRecruiterSubject({ status: 'approved', candidateCode: 'MR-2026-2170' }).includes('MR-2026-2170'));
for (const st of ['pending', 'rejected']) {
  const body = adminToRecruiterMessage({ ...reqMeta, status: st, candidate: cand });
  ok(`${st} → recruiter message leaks NO contact`, !body.includes('9573070385') && !body.includes('mglover961994') && !body.includes('BHARATHI'), body.slice(0, 60));
  ok(`${st} → recruiter message still identifies the request`, body.includes('MR-2026-2170'));
}
const rej = adminToRecruiterMessage({ ...reqMeta, status: 'rejected', candidate: cand });
ok('rejected → asks for a review instead of promising an update', /reply with the role/i.test(rej), rej.slice(-160));
const canApproved = adminToCandidateMessage({ candidateName: 'BHARATHI DIVAKAR', gender: 'Male', status: 'approved', candidateCode: 'MR-2026-2170', requestedAt: '27 Dec 2026, 8:03 am', recruiter: { name: 'divakar', mobile: '8073002207', email: 'divakar.reddy@nutrova.com' } });
ok('approved → candidate told it was approved', /approved/i.test(canApproved));
ok('approved → candidate sees WHO may call them', canApproved.includes('divakar') && canApproved.includes('8073002207'));
ok('approved → candidate gets the never-pay warning', canApproved.includes('never asks candidates to pay'));
ok('approved → candidate told to confirm role/salary first', /job title, company, location, salary/i.test(canApproved));
const canPending = adminToCandidateMessage({ candidateName: 'BHARATHI DIVAKAR', gender: 'Male', status: 'pending', candidateCode: 'MR-2026-2170', recruiter: { name: 'divakar', mobile: '8073002207', email: 'a@b.co' } });
ok('pending → candidate is NOT given the recruiter contact', !canPending.includes('8073002207') && !canPending.includes('a@b.co') && !canPending.includes('divakar'), canPending.slice(0, 70));
ok('pending → candidate told no action needed', canPending.includes('No action is needed'));
ok('candidate subject reads as English, not "was pending"', adminToCandidateSubject({ status: 'pending' }).includes('has requested your contact details'), adminToCandidateSubject({ status: 'pending' }));
ok('messages keep blank lines between paragraphs', /^[^\n]+\n\n[^\n]/.test(recApproved) && /^[^\n]+\n\n[^\n]/.test(canApproved), JSON.stringify(recApproved.slice(0, 24)));
ok('greeting respects gender (Male → Sir)', greetRespectful('BHARATHI DIVAKAR', 'Male') === 'Dear BHARATHI Sir,', greetRespectful('BHARATHI DIVAKAR', 'Male'));
ok('greeting respects gender (Female → Ma\'am)', greetRespectful('Priya Sharma', 'Female') === "Dear Priya Ma'am,", greetRespectful('Priya Sharma', 'Female'));
ok('unknown gender guesses nothing', greetRespectful('Priya Sharma', '') === 'Dear Priya,' && greetRespectful('', '') === 'Dear Sir/Madam,');
ok('approval cards use the recruiter template', approvalsSrc.includes('adminToRecruiterMessage(') && approvalsSrc.includes('chat(req.recruiter_mobile, recruiterBody)'));
ok('approval cards use the candidate template', approvalsSrc.includes('adminToCandidateMessage(') && approvalsSrc.includes('chat(candidateMobile, candidateBody)'));
ok('approval row keeps the profile the templates need', approvalsSrc.includes("profile: (r.profile ?? null)"));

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
ok('filter sheet clears the system navigation bar', /paddingBottom: sheetBottomRoom\(insets\.bottom, 16\)/.test(feedSrc));
// ── the reported bug, tested properly: a Modal whose inset arrives as 0 ────
const layoutSrc = readFileSync(resolve(libDir, 'layout.ts'), 'utf8');
const loadLayout = async (os, screen, win, tag) => {
  const stub =
    'const Platform = { OS: "' + os + '" }; ' +
    'const Dimensions = { get: (u) => ({ height: u === "screen" ? ' + screen + ' : ' + win + ' }) };';
  const src = layoutSrc.replace(/^import \{[^}]*\} from 'react-native';?$/m, () => stub);
  const file = resolve(tmp, 'layout-' + tag + '.mts');
  writeFileSync(file, src);
  const mod = await import(pathToFileURL(file).href);
  return mod.sheetBottomRoom;
};
{
  // 3-button Android bar, BUT the Modal reports no inset at all (the failure
  // the user kept hitting): screen 800dp, usable window 752dp → 48dp bar.
  const f = await loadLayout('android', 800, 752, 'zeroIn');
  ok('android, zero inset reported → measured bar height used', f(0, 16) === 64, String(f(0, 16)));
  ok('never returns just the base', f(0, 16) > 16);
  ok('a real inset still wins', f(60, 16) === 76, String(f(60, 16)));
}
{
  // edge-to-edge: window == screen, so only the hard floor protects the footer
  const f = await loadLayout('android', 800, 800, 'edge');
  ok('android, edge-to-edge → floor keeps clearance', f(0, 16) === 46, String(f(0, 16)));
  ok('android floor clears a 3-button bar', f(0, 16) >= 16 + 30, String(f(0, 16)));
}
{
  const f = await loadLayout('ios', 900, 900, 'ios');
  ok('ios uses its own smaller floor', f(0, 12) === 22, String(f(0, 12)));
  ok('ios honours the real inset', f(34, 12) === 46, String(f(34, 12)));
}
// every bottom-anchored sheet must go through the shared helper
const sheetStrays = [];
const walkSheets = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, e.name);
    if (e.isDirectory()) { walkSheets(full); continue; }
    if (!/\.tsx$/.test(e.name)) continue;
    for (const line of readFileSync(full, 'utf8').split('\n')) {
      if (/paddingBottom:/.test(line) && /insets\.bottom/.test(line) && !/sheetBottomRoom/.test(line)) {
        sheetStrays.push(`${full.replace(resolve(here, '../..') + '/', '')}:${line.trim().slice(0, 48)}`);
      }
    }
  }
};
walkSheets(resolve(here, '../../src'));
ok('build is identifiable in-app', readFileSync(resolve(here, '../../app.json'), 'utf8').includes('"version": "1.2.12"') && readFileSync(resolve(libDir, 'theme.ts'), 'utf8').includes("APP_VERSION = '1.2.12'") && readFileSync(resolve(here, '../../app.json'), 'utf8').includes('"versionCode": 1031'));
// The reason 1031 exists: Play burned 1030 with the alpha rollout on 31 Dec.
ok('identity: the version code is above the one already rolled out to alpha (1030)', (readFileSync(resolve(here, '../../app.json'), 'utf8').match(/"versionCode": (\d+)/)[1] | 0) > 1030);
// ── the REAL cause of the covered footer: the list could not shrink ───────
ok('filter list can shrink inside the capped sheet', /modalList: \{ flexGrow: 0, flexShrink: 1 \}/.test(feedSrc));
ok('ticket list can shrink inside the capped sheet', /sheetScroll: \{ flexGrow: 0, flexShrink: 1 \}/.test(ticketsSrc));
ok('filter sheet has no non-shrinkable wrapper', !/<View style=\{\[styles\.modalSheet/.test(feedSrc));
ok('filter sheet body is a direct child of the padded sheet', /onPress=\{\(\) => undefined\}\n\s+style=\{\[styles\.modalSheet/.test(feedSrc));
// a scroll region that cannot shrink is what pushed the footer under the bar
const rigidScrolls = [];
for (const [name, src] of [['filters', feedSrc], ['tickets', ticketsSrc], ['profile', readFileSync(resolve(here, '../../src/app/my-profile.tsx'), 'utf8')], ['job', readFileSync(resolve(here, '../../src/app/job/[id].tsx'), 'utf8')]]) {
  for (const m of src.matchAll(/^\s*(\w*[Ss]croll\w*|modalList):\s*\{([^}]*)\},$/gm)) {
    const body = m[2];
    if (/flexGrow: 0/.test(body) && !/flexShrink: 1/.test(body)) rigidScrolls.push(`${name}.${m[1]}`);
  }
}
ok('no sheet scroll region is rigid', rigidScrolls.length === 0, rigidScrolls.join(', '));
ok('no sheet adds a raw inset without the shared helper', sheetStrays.length === 0, sheetStrays.join(' | '));

// ── Job Seeker plans page: pay inside the card, Google Play first ───────────
const plansSrc = readFileSync(resolve(here, '../../src/app/(tabs)/plans.tsx'), 'utf8');
const billingSrc = readFileSync(resolve(here, '../../src/lib/billing.ts'), 'utf8');
const commerceEditorSrc = readFileSync(resolve(here, '../../src/components/CommerceEditor.tsx'), 'utf8');
const profileSrc = readFileSync(resolve(here, '../../src/app/my-profile.tsx'), 'utf8');
const vacancySrc = readFileSync(resolve(here, '../../src/app/post-vacancy.tsx'), 'utf8');
const adsSrc = readFileSync(resolve(libDir, 'ads.ts'), 'utf8');
const adUnitsSrc = readFileSync(resolve(libDir, 'adUnits.ts'), 'utf8');
const adminSettingsSrc = readFileSync(resolve(here, '../../src/app/admin/settings.tsx'), 'utf8');
ok('plans: no "pay below" bounce', !/Pay below/.test(plansSrc));
ok('plans: standalone payment section removed', !/3 · PAY/.test(plansSrc));
ok('plans: pay helpers take an explicit plan id', /payViaGooglePlay\(id\)/.test(plansSrc) && /payViaRazorpay\(id\)/.test(plansSrc));
ok('plans: no helper still reads stale selectedPlan', !/payViaGooglePlay\(\)/.test(plansSrc) && !/payViaRazorpay\(\)/.test(plansSrc));
ok('plans: amount recorded is the tapped plan price', /plan: planId,\n\s+amountInr: cfg\.price,/.test(plansSrc));
ok('plans: card is a View so its buttons get the tap', /<View\s+key=\{id\}\s+style=\{\[/.test(plansSrc));
for (const st of ['compareOpen', 'historyOpen', 'faqOpen', 'notesOpen']) {
  const setter = `set${st.charAt(0).toUpperCase()}${st.slice(1)}`;
  ok(`plans: ${st} starts collapsed`, new RegExp(`const \\[${st}, ${setter}\\] = useState\\(false\\)`).test(plansSrc));
}
// ── Plans screen redesign: sticky header, in-card dual pay, accordion utility ─
ok('plans: header sticks while the page scrolls', /stickyHeaderIndices=\{\[0\]\}/.test(plansSrc));
ok('plans: header carries title + brand subtitle + help', /Plans &amp; Subscription/.test(plansSrc) && /<CaseMark \/>/.test(plansSrc) && /Pharma Jobs Sales/.test(plansSrc));
ok('plans: back arrow only appears when there is somewhere to go back to', /router\.canGoBack\(\)/.test(plansSrc) && /router\.back\(\)/.test(plansSrc));
ok('plans: help button opens the real support surface', /router\.push\('\/legal\?tab=support'\)/.test(plansSrc));
ok('plans: no TOP inset of its own (tab layout owns the status bar) — bottom clearance only', !/insets\.top|edges=\{/.test(plansSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')) && /useSafeAreaInsets/.test(plansSrc));
ok('plans: active plan card shows a real days-remaining progress bar', /activePct/.test(plansSrc) && /barTrack/.test(plansSrc) && /barFill/.test(plansSrc));
ok('plans: no absolute ribbons can cover a price', !/position: 'absolute'/.test(plansSrc));
ok('plans: badges live in an in-card strip on every card', (plansSrc.match(/style=\{S\.strip\}/g) || []).length === 2);
ok('plans: split header keeps price and validity on the right', (plansSrc.match(/style=\{S\.priceBox\}/g) || []).length === 2);
ok('plans: feature checklists are two columns', /featItem: \{\n\s+width: '50%'/.test(plansSrc));
ok('plans: green checkmark on every feature row', /featTick: \{ color: UI\.green/.test(plansSrc));
ok('plans: per-day price is floored so it never overstates', /Math\.floor\(v \* 100\) \/ 100/.test(plansSrc));
ok('plans: Free card button is a disabled state, not a dead tap', /Default after expiry/.test(plansSrc) && /freeBtn/.test(plansSrc));

// both payment methods render on every paid card, Razorpay first per the brief
ok('plans: both methods render side by side per card', /methodOrder\.map/.test(plansSrc) && /payRow/.test(plansSrc));
ok('plans: Razorpay stays wired to the real checkout', /void payViaRazorpay\(id\)/.test(plansSrc));
ok('plans: Google Play stays wired to real in-app billing', /void payViaGooglePlay\(id\)/.test(plansSrc));
ok('plans: Google Play is the PRIMARY button, Razorpay the outline secondary', /const PRIMARY_METHOD: 'razorpay' \| 'play' = 'play'/.test(plansSrc) && /PRIMARY_METHOD === 'razorpay' \? \['razorpay', 'play'\] : \['play', 'razorpay'\]/.test(plansSrc));
ok('plans: emphasis comes from the button role, colour from the brand', /role=\{index === 0 \? 'primary' : 'secondary'\}/.test(plansSrc) && /filled\s*\?\s*\[S\.payBtnFilled, \{ backgroundColor: brand \}/.test(plansSrc) && /: \[S\.payBtnOutline, \{ borderColor: brand \}\]/.test(plansSrc));
ok('plans: the section subtitle follows the switch instead of contradicting it', /PRIMARY_METHOD === 'play' \? 'Google Play or Razorpay' : 'Razorpay or Google Play'/.test(plansSrc));
ok('plans: help copy leads with Google Play, not Razorpay', /The green Google Play button pays inside Google Play/.test(plansSrc) && /'Use the payment button inside the plan card you want — Google Play or Razorpay\.'/.test(plansSrc));
ok('plans: the play mark goes white on the filled button', /<PlayMark[^>]*mono=\{filled \? '#FFFFFF' : undefined\}/.test(plansSrc));
ok('plans: Razorpay button uses brand colours', /razor: '#3395FF'/.test(plansSrc) && /razorShadow: '#0C2451'/.test(plansSrc));
ok('plans: Google Play button uses brand green', /play: '#01875F'/.test(plansSrc) && /<PlayMark[^>]*mono=/.test(plansSrc));
ok('plans: a spinner shows per card AND per method', /isBusy\(method, id\)/.test(plansSrc) && /paying\?\.method === method && paying\?\.plan === planId/.test(plansSrc));
ok('plans: an unavailable method is disabled with an honest reason', /'Razorpay OFF'/.test(plansSrc) && /'Play Billing OFF'/.test(plansSrc));
ok('plans: disabled while any payment is in flight', /disabled=\{!available \|\| busy\}/.test(plansSrc));
ok('plans: renew vs pay-now wording follows the active plan', /renew=\{isCurrent\}/.test(plansSrc) && /Renew · |Pay Now · /.test(plansSrc));

// money values stay data-driven — nothing from the brief is hardcoded as a price
ok('plans: price comes from live commerce settings, not literals', /\{formatINR\(plan\.price\)\}/.test(plansSrc) && !/₹77/.test(plansSrc) && !/₹30/.test(plansSrc));
ok('plans: validity comes from the settings row too', /for \{plan\.validityDays\} days/.test(plansSrc));
ok('plans: limits come from the settings row, and 9999 renders as Unlimited', /function limitLabel/.test(plansSrc) && /plan\.unlimited \|\| plan\.dailyLimit >= 9999 \? 'Unlimited'/.test(plansSrc) && !/'9,999'/.test(plansSrc));

// the utility list is five accordions, all collapsed by default
ok('plans: utility list renders five accordions', (plansSrc.match(/<Accordion/g) || []).length === 5);
for (const [accState, accTitle] of [['compareOpen', 'Quick Comparison'], ['historyOpen', 'Payment History'], ['stepsOpen', 'How Payment Works'], ['faqOpen', 'Common Questions'], ['notesOpen', 'Good to Know']]) {
  ok(`plans: ${accTitle} is an accordion driven by ${accState}`, new RegExp(`open=\\{${accState}\\}`).test(plansSrc) && plansSrc.includes(`title="${accTitle}"`));
}
ok('plans: accordion bodies only mount when open', /\{open \? <View style=\{S\.uBody\}>/.test(plansSrc));
ok('plans: comparison still lives behind Quick Comparison', /\{\s*label: 'Payment', values: \['Not needed', 'Razorpay · Google Play'/.test(plansSrc));

const sqlSrc = readFileSync(resolve(here, '../../../supabase/schema.sql'), 'utf8');
const commerceSrc = readFileSync(resolve(libDir, 'commerce.ts'), 'utf8');
ok('price: the TS fallback matches the live row (Starter ₹30, Pro ₹77)', /price: 30,/.test(commerceSrc) && /price: 77,/.test(commerceSrc) && !/price: 99,/.test(commerceSrc) && !/price: 31,/.test(commerceSrc));
ok('price: the SQL fallbacks match the TS fallback (record_app_purchase rejects a mismatch)', (sqlSrc.match(/when v_plan = 'starter' then 30\b/g) || []).length === 2 && (sqlSrc.match(/\n    else 77\b/g) || []).length === 2 && !/then 99\b/.test(sqlSrc) && !/499/.test(sqlSrc));
ok('price: an unread settings row still means ₹30 / ₹77, 30 / 90 days', /"starter":\{"price":30,"validityDays":30/.test(sqlSrc) && /"pro":\{"price":77,"validityDays":90/.test(sqlSrc));
ok('price: the Pro validity fallback is 90 days, not 30', (sqlSrc.match(/when v_plan = 'pro' then 90\b/g) || []).length === 2);

ok('plans: billing terms are disclosed on the card BEFORE the user can pay', /function prepaidTerms/.test(plansSrc) && /Prepaid: \$\{formatINR\(plan\.price\)} covers \$\{\s*plan\.validityDays/.test(plansSrc) && /<Text style=\{S\.termsNote\}>\{prepaidTerms\(plan\)\}<\/Text>/.test(plansSrc));
const plansCopy = plansSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('plans: no user-facing copy claims auto-renewal (both Play base plans are prepaid)', !/[Aa]uto-? renew|automatically renew|renews every|until you cancel/i.test(plansCopy));
ok('plans: the terms line is period-derived, so it cannot drift from the base plan', !/covers (90|30) days/.test(plansSrc) && /or extend it in Google Play › Subscriptions/.test(plansSrc));
ok('plans: an FAQ answers the renewal question the same way', /q: 'Does my plan renew automatically\?'/.test(plansSrc) && /No\. Both Play plans are prepaid/.test(plansSrc) && /nothing is ever charged again on its own/.test(plansSrc));
ok('plans: the disclosure wraps as in-flow text (never an overlay)', /termsNote: \{ fontSize: 9\.5/.test(plansSrc) && !/termsNote[\s\S]{0,80}numberOfLines/.test(plansSrc));

ok('plans: bottom clearance goes through the shared sheetBottomRoom helper (edge-to-edge safe)', /sheetBottomRoom\(insets\.bottom, 20\)/.test(plansSrc) && /from '\.\.\/\.\.\/lib\/layout'/.test(plansSrc));
ok('plans: half-width button labels are measured to fit a 320dp phone', /paddingHorizontal: 6,/.test(plansSrc) && /gap: 5,/.test(plansSrc) && /payTitle: \{ color: '#FFFFFF', fontSize: 11\.5, fontWeight: '900', letterSpacing: -0\.2 \}/.test(plansSrc) && /\} \$\{formatINR\(amount\)\}`;/.test(plansSrc) && !/} • \$\{formatINR/.test(plansSrc));
ok('plans: a huge admin price shrinks instead of truncating or colliding', /adjustsFontSizeToFit/.test(plansSrc) && /minimumFontScale=\{0\.85\}/.test(plansSrc) && (plansSrc.match(/numberOfLines=\{1\}/g) || []).length === 2);
ok('plans: sub-lines stay short enough for a half-width button', /function shortSub/.test(plansSrc) && !/Pay Now · /.test(plansSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
ok('plans: utility bodies unmount when collapsed (page stays short)', /\{open \? <View style=\{S\.uBody\}>\{children\}<\/View> : null\}/.test(plansSrc) && (plansSrc.match(/const \[\w+Open, set\w+Open\] = useState\(false\)/g) || []).length === 5);
ok('plans: progress bar math is clamped to 0..100', /Math\.max\(0, Math\.min\(100, Math\.round\(\(daysLeft \/ activeTotal\) \* 100\)\)\)/.test(plansSrc) && /const activeTotal = Math\.max\(1,/.test(plansSrc));
// — razorpay checkout payload (the "Error in opening checkout" fix) —
ok('razorpay: amount is sent as a STRING of integer paise, never a JS number', /amount: String\(Math\.round\(input\.amountInr \* 100\)\)/.test(billingSrc) && !/amount: Math\.round\(/.test(billingSrc));
ok('razorpay: empty prefill fields are omitted instead of sent as blank strings', billingSrc.includes('if (buyerName) prefill.name = buyerName;') && billingSrc.includes('if (buyerEmail) prefill.email = buyerEmail;') && /\[6-9\]/.test(billingSrc) && billingSrc.includes('prefill.contact = '));
ok('razorpay: checkout text is ASCII-only and the plan-name duplication is gone', /const ascii = \(t: string\) => t\.replace\(/.test(billingSrc) && /\$\{input\.planName\} - The MR to NSM Jobs Network/.test(billingSrc) && !/\$\{input\.planName\} plan —/.test(billingSrc));
ok('razorpay: the SDK JSON-string error is unwrapped into an actionable sentence', billingSrc.includes('function describeRazorpayError(') && billingSrc.includes('parsed.error ?? parsed') && billingSrc.includes('rejected the request before the payment page could open') && billingSrc.includes('Settings > API Keys'));
ok('razorpay: a bare numeric wrapper from a dismissed sheet reads as a cancel, not a failure', billingSrc.includes("detail === 'unknown error'") && /finish\('cancelled', ''\)/.test(billingSrc));

// — login race + AdMob code decoding —
const authCtxSrc = readFileSync(resolve(here, '../../src/context/auth.tsx'), 'utf8');
ok('auth: no_profile is only trusted when the server echoed THIS uid, twice', authCtxSrc.includes('let confirmedMissingProfile = 0;') && authCtxSrc.includes("if (status === 'no_profile' && sameUid(result?.auth_user_id, uid))") && authCtxSrc.includes('if (confirmedMissingProfile >= 2) return { role: null, unknown: false };') && !authCtxSrc.includes('noProfileHits'));

// — the 1.2.8 login dead-end: foreign/stale session token —
const signInSrc = readFileSync(resolve(here, '../../src/app/(auth)/sign-in.tsx'), 'utf8');
const migSrc = readFileSync(resolve(here, '../../../supabase/migrations/20261230_resolve_member_role_identity_statuses.sql'), 'utf8');
const supaClientSrc = readFileSync(resolve(libDir, 'supabase.ts'), 'utf8');
// — 1027's screenshots: the null-session race that settled a dead-end —
const signInGateSrc = readFileSync(resolve(here, '../../src/app/(auth)/sign-in.tsx'), 'utf8');
ok('auth: a missing session is never a definitive answer', authCtxSrc.includes('if (!uid) return { role: null, unknown: true };') && !authCtxSrc.includes('if (!uid) return { role: null, unknown: false };'));
ok('auth: resolveRole never settles the gate when there is no session', (() => {
  const i = authCtxSrc.indexOf('const seq = (resolveSeq.current += 1);');
  const block = authCtxSrc.slice(i, i + 520);
  const noSession = block.slice(block.indexOf('if (!next?.user.id)'), block.indexOf('const result = await fetchRole'));
  return noSession.includes('setRoleSettled(false)') && !noSession.includes('setRoleSettled(true)');
})());
ok('auth: an INITIAL_SESSION null cannot clobber the gate mid-flight', authCtxSrc.includes("if (name === 'INITIAL_SESSION') {") && authCtxSrc.includes('const { data } = await supabase.auth.getSession();') && authCtxSrc.includes('if (!gateAnswered.current) await resolveRole(data.session);'));
ok('auth: a null event is verified against the auth client BEFORE it discards the lookup', (() => {
  const i = authCtxSrc.indexOf("if (name === 'INITIAL_SESSION')");
  const recheck = authCtxSrc.indexOf('if (roleFor.current) {', i);
  const bump = authCtxSrc.indexOf('resolveSeq.current += 1;', i);
  const settled = authCtxSrc.indexOf('setRoleSettled(false); // not settled', i);
  return i >= 0 && recheck >= 0 && bump > recheck && settled > bump;
})());
ok('auth: refetch is decided by uid plus gate state, not object identity', authCtxSrc.includes('const sameMember = roleFor.current?.user.id === next.user.id;') && authCtxSrc.includes('if (!sameMember || !gateAnswered.current) {') && !authCtxSrc.includes('if (next !== roleFor.current) {'));
ok('auth: no code path settles the gate while there is no session', (() => {
  const i = authCtxSrc.indexOf('const signOut = async () => {');
  const block = authCtxSrc.slice(i, authCtxSrc.indexOf('};', i));
  return block.includes('setRoleSettled(false)') && !block.includes('setRoleSettled(true)') && block.includes('setRoleUid(null);');
})());
// — the 1027 field loop: heal → TOKEN_REFRESHED → new probe → heal —
ok('auth: healing the session cannot restart the role probe', authCtxSrc.includes('const isSelfHealEvent = (): boolean =>') && authCtxSrc.includes('if (sameMember && isSelfHealEvent()) return;') && authCtxSrc.includes('let authHealAt = 0;') && authCtxSrc.includes('authHealInProgress = false;'));
ok('auth: only one role probe runs per member at a time', authCtxSrc.includes('const probeUid = useRef<string | null>(null);') && authCtxSrc.includes('if (sameMember && probeUid.current === next.user.id) return;') && authCtxSrc.includes('probeUid.current = next.user.id;') && authCtxSrc.includes('if (probeUid.current === next.user.id) probeUid.current = null;'));
ok('auth: a probe has a wall-clock budget and reports unknown when spent', authCtxSrc.includes('const PROBE_BUDGET_MS = 11000;') && authCtxSrc.includes('if (Date.now() - startedAt > PROBE_BUDGET_MS) {') && authCtxSrc.includes('const MAX_HEAL_REFRESHES = 1;') && authCtxSrc.includes('if (!allowRefresh) return;'));
ok('auth: Retry bypasses the in-flight guard so it can never be ignored', authCtxSrc.includes('probeUid.current = null;\n    setRoleSettled(false);'));
ok('auth: the waiting gate is DELETED — no spinner, Retry-pair or dead-end screen exists', !signInGateSrc.includes('Checking your account') && !signInGateSrc.includes('gateStuck') && !signInGateSrc.includes('RoleRecoveryButtons') && !signInGateSrc.includes('roleError') && !signInGateSrc.includes('Could not confirm your account role'));ok('auth: an expired saved token is refreshed BEFORE the probe; a dead one lands on sign-in', authCtxSrc.includes("markProbeFailure('saved login token expired") && authCtxSrc.includes('result = await fetchRole(working);') && authCtxSrc.includes("signOut({ scope: 'local' });"));
ok('auth: cold-start double probes are deduped at resolveRole entry, BEFORE the seq bump', (() => {
  const enter = authCtxSrc.indexOf('if (next?.user.id && probeUid.current === next.user.id) return null;');
  const bump = authCtxSrc.indexOf('const seq = (resolveSeq.current += 1);');
  const claim = authCtxSrc.indexOf('probeUid.current = next.user.id;', bump);
  const preflight = authCtxSrc.indexOf("markProbeFailure('saved login token expired");
  return enter >= 0 && enter < bump && claim >= 0 && claim < preflight && authCtxSrc.includes('if (probeUid.current === next.user.id) probeUid.current = null;');
})());
ok('auth: every failure class is named, and the waiting screen shows the last one', authCtxSrc.includes("markProbeFailure(`server: ${") && authCtxSrc.includes('markProbeFailure(`network: ') && authCtxSrc.includes('markProbeFailure(status ? ') && authCtxSrc.includes('export const getRoleProbeReport'));
ok('auth: unconfirmable sign-ins state the reason where the member can act (the form)', authCtxSrc.includes('Could not confirm your role') && authCtxSrc.includes('no member record yet') && authCtxSrc.includes('const why = getRoleProbeReport();'));
ok('auth: every settled answer records the uid it belongs to', authCtxSrc.includes('setRoleUid(next.user.id);') && authCtxSrc.includes('roleUid, refreshRole') && (authCtxSrc.match(/setRoleUid\(/g) || []).length >= 6);
ok('auth: the sign-in screen routes ONLY a confirmed role, never a gate state', signInGateSrc.includes('if (!loading && session && memberRole) {') && !signInGateSrc.includes('staleGate') && !signInGateSrc.includes('roleSettled'));
ok('auth: the probe declares which uid it expects so a wrong token cannot answer', authCtxSrc.includes('{ p_expected_uid: uid }'));
ok('auth: uid_mismatch and unknown_identity are transient, never a dead end', sqlSrc.includes("'status', 'uid_mismatch'") && sqlSrc.includes("'status', 'unknown_identity'") && authCtxSrc.includes("sawForeignIdentity || status !== 'member'"));
ok('auth: a foreign session is healed by re-reading then refreshing the session', authCtxSrc.includes('async function healSession(') && authCtxSrc.includes('allowRefresh: boolean,') && authCtxSrc.includes('await supabase.auth.getSession();') && authCtxSrc.includes('await supabase.auth.refreshSession();'));
ok('auth: signOut only on a genuine rejection — an offline phone is never logged out', authCtxSrc.includes("if (name === 'AuthRetryableFetchError' || name === 'AuthUnknownError') return false;") && authCtxSrc.includes("if (error && refreshTokenRejected(error)) await supabase.auth.signOut({ scope: 'local' });") && !authCtxSrc.includes('if (error && foreignIdentity && refreshTokenRejected(error))'));
ok('auth: the retry window is widened so a slow token cannot lose', authCtxSrc.includes('for (const delay of [0, 300, 800, 1600, 2600, 4000])'));
ok('supabase: a session restored from another project is refused and deleted, not replayed', supaClientSrc.includes('function sessionMatchesProject(raw: string): boolean') && supaClientSrc.includes('storage,') && supaClientSrc.includes('AsyncStorage.removeItem(key).catch('));
ok('supabase: unparsable or issuer-less payloads are never destroyed', supaClientSrc.includes('return true; // not JSON we own') && supaClientSrc.includes('if (!iss) continue;'));
ok('supabase: only a PROVABLY different *.supabase.co project is rejected, never a custom domain', supaClientSrc.includes('function issuerIsForeignProject(issHost: string): boolean') && supaClientSrc.includes('return issHost.endsWith(SUPABASE_HOST_SUFFIX) && THIS_PROJECT_HOST.endsWith(SUPABASE_HOST_SUFFIX);') && supaClientSrc.includes('if (!issuerIsForeignProject(hostOf(iss))) return true;'));
ok('supabase: base64url decoding needs no Buffer/atob polyfill', supaClientSrc.includes("const B64URL = 'ABCDEFGHIJKLM") && supaClientSrc.includes('function decodeBase64Url(input: string): string'));
ok('sql: schema.sql and the applied migration define the identical function', (() => {
  const fn = (t: string) => {
    const s = t.indexOf('create or replace function public.resolve_current_member_role(');
    return s < 0 ? '' : t.slice(s, t.indexOf('$$;', s) + 3);
  };
  return fn(sqlSrc) === fn(migSrc) && fn(sqlSrc).length > 1500;
})());
ok('sql: the old 0-argument function is dropped before the new signature is created', migSrc.includes('drop function if exists public.resolve_current_member_role();') && migSrc.includes('resolve_current_member_role(p_expected_uid uuid default null)') && migSrc.includes('grant execute on function public.resolve_current_member_role(uuid) to authenticated;'));
ok('sql: no stale 0-arg grant survives in schema.sql', !sqlSrc.includes('grant execute on function public.resolve_current_member_role() to authenticated'));
ok('sign-in: no waiting/dead-end screens remain — the form is the only landing state', !signInSrc.includes('<SignInAccountLine />') && !signInSrc.includes('<RoleRecoveryButtons') && !signInSrc.includes('<ProbeNote />') && !signInSrc.includes('No member record is attached to this sign-in yet'));ok('ads: the compiled rewarded fallback is the unit that exists under Standard serving', adUnitsSrc.includes("rewarded: 'ca-app-pub-3694622521401615/5019287070'") && !/rewarded: 'ca-app-pub-3694622521401615\/5019287023'/.test(adUnitsSrc));
const playListingSrc = readFileSync(resolve(here, '../../../android/PLAY_STORE_LISTING.md'), 'utf8');
// Every paste-ready release note for the build that is going to Play must respect the
// console's hard limits and must never leak internals to end users.
ok('docs: every 1031 release note fits Play\u2019s 500-char limit and names no internals', (() => {
  const forbidden = ['Supabase', 'R8', 'ca-app-pub', 'versionCode', 'AdMob', 'JWT', 'keystore', 'mapping', 'RPC', 'PostgREST'];
  const heads = ['1031 / 1.2.12 \u2014 USE THIS ONE', '1031 / 1.2.12 \u2014 short variant', '1031 / 1.2.12 \u2014 minimal variant'];
  const notes = [];
  for (const h of heads) {
    const i = playListingSrc.indexOf(h);
    const j = playListingSrc.indexOf('```', i);
    const k = playListingSrc.indexOf('```', j + 3);
    if (i < 0 || j < 0 || k < 0) return false;
    notes.push(playListingSrc.slice(j + 3, k).trim().replace(/\s+/g, ' '));
  }
  if (notes.length !== 3) return false;
  const claims = [
    /profile/i.test(notes[0]) && /Missing|missing/i.test(notes[0]),
    /Apply/i.test(notes[0]) && /reveal/i.test(notes[0]),
    /edit/i.test(notes[0]) && /delete/i.test(notes[0]),
  ];
  return notes.every((n) => n.length > 80 && n.length <= 500) &&
    notes.every((n) => !forbidden.some((w) => n.includes(w))) &&
    claims.every(Boolean) &&
    // the shorter variants must never promise something the primary does not say
    notes.slice(1).every((n) => !/delete|edit|Pending|LIVE/i.test(n) || /delete|edit|Pending|LIVE/i.test(notes[0]));
})());
const standby1028 = readFileSync(resolve(here, '../../../android/PLAY_STORE_LISTING.md'), 'utf8');
ok('docs: because 1027 shipped untested on-device, a higher R8-off fallback is documented', standby1028.includes('the **1028 standby build**') && standby1028.includes('Halt rollout') && standby1028.includes('a **higher** version code'));
ok('docs: 1030 is recorded as consumed by the alpha rollout, and 1031 is the build to upload', playListingSrc.includes('Upload **1031**') && playListingSrc.includes('**1030 is consumed**') && playListingSrc.includes('1023 must never be uploaded') && /1025 \(run 52706611539\) \| on \| 1× \| 49,942,543 B \| 41,948,534 B \| ❌ \*\*none\*\*/.test(playListingSrc));
ok('sign-in: every dead-end copy is gone entirely (gate removal)', !/sign out and register again here with the same number/.test(signInSrc) && !/No member record is attached/.test(signInSrc) && !/Checking your account/.test(signInSrc));ok('auth: stale-token no_profile retries instead of dead-ending, so correct logins open', /last = \{ role: null, unknown: true \};\n      (markProbeFailure\([^\n]*\);\n      )?continue;/.test(authCtxSrc));
ok('auth: gate-free contract — signIn resolves the role inline and RETURNS it (throws otherwise)', authCtxSrc.includes('signIn: (email: string, password: string) => Promise<MemberRole>;') && authCtxSrc.includes('const r = await fetchRole(s);') && authCtxSrc.includes('return r.role;'));
ok('auth: cold start opens instantly from the cached role, server verified in background', authCtxSrc.includes('const cached = await readCachedRole(s.user.id);') && authCtxSrc.includes('void reconcile(s, cached);') && authCtxSrc.includes('const reconcile = async (next: Session, applied: MemberRole)'));
ok('auth: auto session drops are LOCAL-only (scope local) — a member is never killed server-side', (authCtxSrc.match(/signOut\(\{ scope: 'local' \}\)/g) || []).length >= 5);
ok('auth: an in-app refresh failure never evicts a member who already holds a role', authCtxSrc.includes('if (appliedRole.current === null) {') && authCtxSrc.includes('const appliedRole = useRef<MemberRole | null>(null);'));
ok('ads: googleMobileAds/error-code-* strings are decoded, not echoed raw', /const AD_CODE_HELP: Record<string, string> = \{/.test(adsSrc) && /'invalid-request':/.test(adsSrc) && /'app-id-missing':/.test(adsSrc) && /'request-id-mismatch':/.test(adsSrc));
ok('ads: the code is stripped from Google message text so it never prints twice', adsSrc.includes('error-code-[a-z-]') && adsSrc.includes('Google: ${clean}'));
ok('ads: a failed request is still decoded into a short human label where it is recorded', /export function adCodeLabel\(code: string\): string/.test(adsSrc) && /export function explainAdError/.test(adsSrc) && readFileSync(resolve(here, '../../src/components/BannerAd.tsx'), 'utf8').includes('recordBannerAttempt'));

// — CI R8 / Play deobfuscation warning —
const wfSrc = readFileSync(resolve(here, '../../../.github/workflows/build-expo-aab.yml'), 'utf8');
const r8Keep = readFileSync(resolve(here, '../../ci-r8-keep.pro'), 'utf8');
ok('CI: R8 is opt-in and defaults to off so today\u2019s proven build is unchanged', /enable_r8:/.test(wfSrc) && /default: 'off'/.test(wfSrc) && /R8_FLAG=false/.test(wfSrc));
ok('CI: enabling R8 forbids renaming, which is what crashed build 1010', r8Keep.includes('-dontobfuscate') && /-keep class androidx\.\w+\.\*\* \{ \*; \}/.test(r8Keep) && /-keep class \* extends androidx\.room\.RoomDatabase/.test(r8Keep) && /-keep class androidx\.startup\.\*\*/.test(r8Keep));
ok('CI: resource shrinking stays off either way (resource-id reflection risk)', /shrinkResources = false/.test(wfSrc) && /enableShrinkResourcesInReleaseBuilds=false/.test(wfSrc));
const ciStampSrc = readFileSync(resolve(here, '../../../.github/workflows/build-expo-aab.yml'), 'utf8');
ok('CI: enable_r8=on stamps minification into the generated app module, not just afterEvaluate', ciStampSrc.includes("'minifyEnabled enableMinifyInReleaseBuilds'") && ciStampSrc.includes("'minifyEnabled true // CI enable_r8=on'") && ciStampSrc.includes("new File(rootDir.parentFile, 'ci-r8-keep.pro').absolutePath"));
ok('CI: the stamp step can actually see the enable_r8 input', (() => {
  const i = ciStampSrc.indexOf('name: Stamp versionCode');
  const j = ciStampSrc.indexOf('ENABLE_R8:-off');
  const stepEnv = ciStampSrc.slice(i, i + 400);
  return i >= 0 && j > i && stepEnv.includes('ENABLE_R8: \${{ inputs.enable_r8 }}');
})());
ok('CI: the mapping probe knows AGP 8 renamed the entry, and dumps BUNDLE-METADATA', wfSrc.includes('BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map') && wfSrc.includes("'base/META-INF/com/android/build/gradle/app-mapping.txt'") && wfSrc.includes("n.startswith('BUNDLE-METADATA/')") && /name: r8-mapping/.test(wfSrc) && /-PciEnableR8=\$\{R8_FLAG\}/.test(wfSrc));

// — job-role "Others" —
const jobRolesSrc = readFileSync(resolve(libDir, 'jobRoles.ts'), 'utf8');
const adminPostSrc = readFileSync(resolve(here, '../../src/app/admin/post.tsx'), 'utf8');
ok('jobRoles: Others is offered after the seven pharma roles, and stays last', /'NSM',\n\]/.test(jobRolesSrc) && /export const OTHER_ROLE = 'Others';/.test(jobRolesSrc) && /\[...JOB_ROLES, OTHER_ROLE\]/.test(jobRolesSrc));
ok('jobRoles: an already-custom saved role stays visible in the picker instead of vanishing', /\[current, OTHER_ROLE\]/.test(jobRolesSrc) && /options={roleOptionsFor\(form.type\)}/.test(vacancySrc) && /options={roleOptionsFor\(form.type\)}/.test(adminPostSrc));
ok('jobRoles: naming the role stores the name, leaving it blank still stores Others', /return custom \|\| OTHER_ROLE;/.test(jobRolesSrc) && /\.slice\(0, 40\)/.test(jobRolesSrc));
ok('post-vacancy: Others reveals a free-text box and stores the resolved role', /import \{[^}]*OTHER_ROLE[^}]*resolveRole[^}]*\} from '@\/lib\/jobRoles';/.test(vacancySrc) && /placeholder="Mention the role, e.g. District Manager"/.test(vacancySrc) && /type: resolveRole\(form.type, otherRole\),/.test(vacancySrc));
ok('admin post: same Others control, and typed text beats the stored value on edit', /type: resolveRole\(form.type, otherRole \|\| \(editing \? form.type : ''\)\),/.test(adminPostSrc) && /if \(v !== OTHER_ROLE\) setOtherRole\(''\);/.test(adminPostSrc));
ok('role lists are no longer duplicated per screen', !/const JOB_ROLES = \[/.test(vacancySrc) && !/const JOB_ROLES = \[/.test(adminPostSrc));

// — release 1020 UI + Razorpay fixes —
ok('plans: header help control is labelled, not a bare question mark', /<Text style={S.headerHelp}>Help<\/Text>/.test(plansSrc) && !/<Text style={S.headerHelp}>\?<\/Text>/.test(plansSrc));
ok('plans: no user-facing copy points at a "?" button any more', !/from the \? button/.test(plansSrc) && /Tap Help \(top right\)/.test(plansSrc));
ok('razorpay: failures carry the SDK reason instead of one generic message', /detail: string }>/.test(billingSrc) && /internal_description/.test(billingSrc) && /Razorpay said: \$\{detail\}/.test(plansSrc));
ok('razorpay: a failed module load is retried, not cached forever', !/if \(razorpayCached !== undefined\) return razorpayCached;/.test(billingSrc) && /if \(razorpayCached\) return razorpayCached;/.test(billingSrc) && /Only a SUCCESSFUL load is cached/.test(billingSrc));
ok('razorpay: a test key or malformed key is refused with its own message', /is a TEST key \(rzp_test_\)\. Real customers cannot pay with it/.test(billingSrc) && /must start with rzp_live_ or rzp_test_/.test(billingSrc));
ok('razorpay: a hung checkout settles on a guard so the button cannot spin forever', /no response from Razorpay/.test(billingSrc) && /const guard = setTimeout\(\n      \(\) => finish\('failed', '', 'no response from Razorpay/.test(billingSrc));
ok('razorpay: the plans screen names the missing piece (switch vs key)', /A Razorpay key IS saved, but the \"Razorpay ON\" switch is off/.test(plansSrc) && /has not saved a Razorpay Key ID yet/.test(plansSrc));
ok('admin: the Razorpay live key sits behind an explicit ✏️ Edit lock like the Play IDs', /const \[rzUnlocked, setRzUnlocked\] = useState\(false\);/.test(commerceEditorSrc) && /toggleRazorpayLock/.test(commerceEditorSrc) && /editable={rzUnlocked}/.test(commerceEditorSrc) && /setRzUnlocked\(false\);/.test(commerceEditorSrc));
ok('admin: key-saved-but-switch-off is warned about on the page itself', /A key is saved but Razorpay is OFF/.test(commerceEditorSrc) && /does not look like a live key/.test(commerceEditorSrc));
ok('profile: required-field stars are red and there is a legend', /reqStar: \{ color: '#DC2626'/.test(profileSrc) && /\{base\}/.test(profileSrc) && /recruiters shortlist only complete profiles/.test(profileSrc) && profileSrc.includes('<Text style={styles.label}>Email (login)<Text style={styles.reqStar}> *</Text></Text>'));
ok('profile: no plain black asterisk label survives', !/>Full Name \*</.test(profileSrc) && !/>Mobile Number \*</.test(profileSrc) && !/>Required role \/ designation \*</.test(profileSrc));

ok('plans: Play purchase pre-flights the SKU and names all three real causes', /const product = await fetchPlayProduct\(sku\);/.test(plansSrc) && /installed outside Google Play \(side-loaded\)/.test(plansSrc) && /closed-testing opt-in link/.test(plansSrc) && /Products included/.test(plansSrc));
ok('plans: a failed Play purchase always says no money was taken, and always clears its spinner', /Nothing was charged/.test(plansSrc) && /No money was taken/.test(plansSrc) && (plansSrc.match(/finally \{\s*setPaying\(null\);/g) || []).length === 2);

ok('plans: fine print survived the section removal', /Each payment id can be used only once/.test(plansSrc) && /extends from your current expiry/.test(plansSrc));
ok('plans: comparison no longer advertises UPI', !/UPI \/ Link \/ Bank/.test(plansSrc));
// the new banner format must be named honestly on the plan a free user reads
ok('plans: Free card discloses banner ads', /text="Banner ads while browsing vacancies"/.test(plansSrc));
ok('plans: paid plans still promise no browse/reveal ads', /no browse\/reveal ads/i.test(plansSrc));

// ── AdMob publisher identity must match across app, ad units and the site ───
// A mismatched or undeployed app-ads.txt is a documented cause of AdMob's
// "Limited ad serving", and it is invisible in the app itself.
const repoRoot = resolve(here, '../../..');
const aaptSrc = readFileSync(resolve(repoRoot, 'public/app-ads.txt'), 'utf8');
const aaptLines = aaptSrc.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
ok('app-ads.txt: exactly one directive line', aaptLines.length === 1, aaptLines.join(' | '));
ok('app-ads.txt: google.com DIRECT with the IAB signature', /^google\.com,\s*pub-\d{16},\s*DIRECT,\s*f08c47fec0942fa0$/.test(aaptLines[0]), aaptLines[0]);
// app.json carries // comments (Expo tolerates them), so read it as text.
const appJsonSrc = readFileSync(resolve(here, '../../app.json'), 'utf8');
const admobAppId = (appJsonSrc.match(/"androidAppId"\s*:\s*"([^"]+)"/) ?? [])[1] ?? '';
const pubFromApp = (admobAppId.match(/ca-app-pub-(\d{16})~/) ?? [])[1] ?? '';
const pubFromFile = aaptLines[0].match(/pub-(\d{16})/)?.[1] ?? '';
const policySrc = readFileSync(resolve(repoRoot, 'public/privacy-policy.html'), 'utf8');
const legalSrcForAds = readFileSync(resolve(libDir, 'legal.ts'), 'utf8');
ok('policy: the deployed privacy policy discloses Google AdMob by name and format', /Advertising — Google AdMob/.test(policySrc) && /<strong>Google AdMob<\/strong>/.test(policySrc) && /<strong>Banner ads<\/strong>/.test(policySrc) && /<strong>Rewarded video ads<\/strong>/.test(policySrc) && /Android advertising ID/.test(policySrc));
ok('policy: it tells users how to opt out and where the rules live', /Opt out of Ads Personalisation/.test(policySrc) && /Settings › Google › Ads/.test(policySrc) && /policies\.google\.com\/privacy/.test(policySrc) && /admob\/answer\/3382183/.test(policySrc));
ok('policy: it states who sees no ads, matching adRules.ts', /Admins never see ads/.test(policySrc) && /paid Starter or Pro plan see no browsing or contact-reveal ads/.test(policySrc));
ok('policy: the in-app Privacy tab names AdMob and drops the "when enabled" hedge', /Ads in this app are served by Google AdMob/.test(legalSrcForAds) && !/when enabled in a production version/.test(legalSrcForAds));
ok('policy: both copies give the same opt-out path and non-sale promise', (legalSrcForAds.match(/Opt out of Ads Personalisation/g) || []).length === 1 && /Opt out of Ads Personalisation/.test(legalSrcForAds) && /We do not sell your name, mobile number/.test(legalSrcForAds) && /We do not sell your name, mobile number, email address/.test(policySrc));
ok('policy: the updated page carries an update date', /Updated 28 December 2026 \(advertising disclosure added\)/.test(policySrc));

ok('app-ads.txt: publisher id == AdMob app id in app.json', !!pubFromApp && pubFromFile === pubFromApp, `${pubFromFile} vs ${pubFromApp}`);
const adsLibSrc = readFileSync(resolve(libDir, 'ads.ts'), 'utf8');
const pubFromUnits = new Set([...adsLibSrc.matchAll(/ca-app-pub-(\d{16})\//g)].map((m) => m[1]));
ok('every ad unit id uses the same publisher', pubFromUnits.size === 1 && pubFromUnits.has(pubFromFile), [...pubFromUnits].join(','));
const netlifyToml = readFileSync(resolve(repoRoot, 'netlify.toml'), 'utf8');
ok('netlify.toml: SPA catch-all does not force-shadow real files', !/force\s*=\s*true/.test(netlifyToml));
ok('netlify.toml: publishes the built dist (where public/ is copied)', /publish\s*=\s*"dist"/.test(netlifyToml));


// ── Admin: Google Play wiring is locked behind a confirmed ✏️ edit ──────────
const commerceUiSrc = readFileSync(resolve(here, '../../src/components/CommerceEditor.tsx'), 'utf8');
ok('admin: play setup locked by default', /const \[gpUnlocked, setGpUnlocked\] = useState\(false\)/.test(commerceUiSrc));
ok('admin: unlocking asks first', /Alert\.alert\(\s*'Unlock Google Play Billing setup\?'/.test(commerceUiSrc));
ok('admin: the cancel option keeps it locked', /\{ text: 'Keep locked', style: 'cancel' \}/.test(commerceUiSrc));
ok('admin: all five id/package fields are read-only while locked', (commerceUiSrc.match(/editable=\{gpUnlocked\}/g) || []).length === 5);
ok('admin: the ON toggle cannot be flipped by mistake', /disabled=\{!gpUnlocked\}/.test(commerceUiSrc));
ok('admin: the block re-locks after a successful save', /setGpUnlocked\(false\); \/\/ live payment wiring goes back behind the lock/.test(commerceUiSrc));
ok('admin: ToggleRow honours disabled', /disabled=\{disabled\}/.test(commerceUiSrc));

// ── Banner ads: live unit, honest gating, overlap-proof placement ──────────
ok(
  'banner: the live AdMob banner unit is exported',
  /export const BANNER_UNIT = 'ca-app-pub-3694622521401615\/4502467616';/.test(adsSrc),
);
ok(
  'banner: rewarded + interstitial use the live config, with the console ids as fallbacks',
  /const REWARDED_UNIT = getAdUnit\('rewarded'\)/.test(adsSrc) &&
    /const INTERSTITIAL_UNIT = getAdUnit\('interstitial'\)/.test(adsSrc) &&
    adUnitsSrc.includes("rewarded: 'ca-app-pub-3694622521401615/5019287070'") &&
    adUnitsSrc.includes("interstitial: 'ca-app-pub-3694622521401615/6901400241'"),
);
const webAdsLibSrc = readFileSync(resolve(libDir, 'ads.web.ts'), 'utf8');
ok(
  'banner: the web stub keeps the same module surface',
  webAdsLibSrc.includes("BANNER_UNIT = 'ca-app-pub-3694622521401615/4502467616'"),
);

// the decision table is pure, so it is tested as behaviour, not as text
const { adsAllowedFor } = await import(pathToFileURL(resolve(libDir, 'adRules.ts')).href);
const adTable = [
  ['admin', 'free', false],
  ['admin', 'pro', false],
  ['recruiter', null, true],
  ['recruiter', 'free', true],
  ['seeker', 'free', true],
  ['seeker', 'starter', false],
  ['seeker', 'pro', false],
  ['seeker', null, false],
  [null, null, false],
];
for (const [adRole, adTier, adWant] of adTable) {
  ok(
    `ads gate: ${adRole} / ${adTier} → ${adWant ? 'banner' : 'no banner'}`,
    adsAllowedFor(adRole, adTier) === adWant,
    String(adsAllowedFor(adRole, adTier)),
  );
}

const bannerSrc = readFileSync(resolve(here, '../../src/components/BannerAd.tsx'), 'utf8');
ok('banner: serves only on android, and only when allowed', /Platform\.OS !== 'android' \|\| !serving/.test(bannerSrc) && /const serving = adsAllowed \|\| \(force === true && role === 'admin'\)/.test(bannerSrc));
ok('banner: force is only ever satisfied by the admin role', /force === true && role === 'admin'/.test(bannerSrc) && !/force === true && role === 'seeker'/.test(bannerSrc));
ok('banner: a failed request is recorded with Google code instead of discarded', /recordBannerAttempt/.test(bannerSrc) && /ok: false, code, message/.test(bannerSrc) && /onAdFailedToLoad=\{\(error\) =>/.test(bannerSrc));
ok('banner: retries once via a key remount, never on an invalid unit id', /key=\{`banner-\$\{bannerUnit\}-\$\{attempt\}`\}/.test(bannerSrc) && /if \(code !== '5' && attempt < 1\) setAttempt/.test(bannerSrc));
ok('ads: Google error codes are translated for a non-developer', /export function explainAdError/.test(adsSrc) && /No fill . AdMob had no ad to serve/.test(adsSrc) && /Invalid ad unit ID/.test(adsSrc) && /export function adsModuleAvailable/.test(adsSrc));
// Owner ask: the Admin console must NOT mount its own test banner.
ok('admin: settings reports ads without mounting a self-test banner', !/banner-admin-selftest/.test(adminSettingsSrc) && !/Run banner self-test/.test(adminSettingsSrc) && !/runAdTest/.test(adminSettingsSrc) && !/<BannerAd/.test(adminSettingsSrc));
ok('admin: the ads card still states the live unit, its source and the policy warning', /label="Banner unit \(live\)"/.test(adminSettingsSrc) && /getAdUnitSource\('banner'\)/.test(adminSettingsSrc) && /AdMob policy violation/.test(adminSettingsSrc));
ok('banner: asks for the LIVE unit id, not a compiled const', /const bannerUnit = useAdUnit\('banner'\)/.test(bannerSrc) && /unitId=\{bannerUnit\}/.test(bannerSrc) && !/unitId=\{BANNER_UNIT\}/.test(bannerSrc));
ok(
  'banner: uses the current adaptive sizes',
  /LARGE_ANCHORED_ADAPTIVE_BANNER/.test(bannerSrc) && /INLINE_ADAPTIVE_BANNER/.test(bannerSrc),
);
ok('banner: never falls back to Google test ids', !/TestIds/.test(bannerSrc));
ok('banner: reserves no space until an ad actually loads', /height: 0,\s*\n\s*overflow: 'hidden',/.test(bannerSrc));
ok('banner: no-fill collapses instead of leaving a gap', /if \(status === 'dead' && deadFor === bannerUnit\) return null;/.test(bannerSrc));
ok('banner: never absolutely positioned (cannot cover the nav bar)', !/position: 'absolute'/.test(bannerSrc));
ok('banner: sized from a real onLayout width', /onLayout=\{onLayout\}/.test(bannerSrc) && /width=\{width\}/.test(bannerSrc) && /Math.abs\(measured - width\) > 8/.test(bannerSrc));
ok('banner: the module is lazy-required like the video ads', /require\('react-native-google-mobile-ads'\)/.test(bannerSrc));
const bannerWebSrc = readFileSync(resolve(here, '../../src/components/BannerAd.web.tsx'), 'utf8');
ok('banner: web preview renders no ad and no box', /return null;/.test(bannerWebSrc));

const adAccessSrc = readFileSync(resolve(libDir, 'adAccess.ts'), 'utf8');

// — ad unit ids live in the database, not in the APK —

ok('adUnits: only a syntactically valid unit id is ever accepted', adUnitsSrc.includes("export const AD_UNIT_RE = /^ca-app-pub-") && adUnitsSrc.includes('export function sanitizeAdUnitId') && adUnitsSrc.includes("return isAdUnitId(value) ? value : '';"));
ok('adUnits: an invalid config value is ignored, never stored', adUnitsSrc.includes('const value = sanitizeAdUnitId(raw?.[kind]);') && adUnitsSrc.includes("adUnitsSrc" ) === false && adUnitsSrc.includes('next[kind] = value;'));
ok('adUnits: overrides are cached on the device for offline cold starts', /const CACHE_KEY = 'pharmajobs\.ad-units\.v1'/.test(adUnitsSrc) && /AsyncStorage\.setItem\(CACHE_KEY/.test(adUnitsSrc) && /export async function hydrateAdUnits/.test(adUnitsSrc));
ok('adUnits: an older cache cannot overwrite a live database answer', /if \(sources\.banner === 'database' \|\| sources\.interstitial === 'database' \|\| sources\.rewarded === 'database'\) return;/.test(adUnitsSrc));
ok('adUnits: components re-render when a config push changes an id', /export function useAdUnit\(kind: AdKind\): string \{[\s\S]{0,200}useSyncExternalStore/.test(adUnitsSrc) && /const listeners = new Set<\(\) => void>\(\);/.test(adUnitsSrc));
ok('ads: hydration is kicked off when the module loads', /void hydrateAdUnits\(\);/.test(adsSrc));
ok('commerce: payment.admob carries the three unit ids', /admob: AdMobSettings;/.test(commerceSrc) && /bannerUnitId: settingsString\(/.test(commerceSrc) && /admob: \{ \.\.\.EMPTY_ADMOB_UNITS \}/.test(commerceSrc));
ok('commerce: loading it applies the live ad units', /applyAdMobConfig\(settings\.payment\.admob\);/.test(commerceSrc) && /void rememberAdUnits\(\);/.test(commerceSrc));
ok('commerce: a malformed unit id is rejected on save, not silently stored', /AdMob \$\{badUnit\.replace\('UnitId', ''\)\} unit id looks wrong/.test(commerceSrc) && /AD_UNIT_RE\.test\(value\)/.test(commerceSrc));
ok('adAccess: recruiters still fetch the live unit ids (they skip the tier query)', /role === 'recruiter'[\s\S]{0,120}ensureAdUnitsLoaded\(\)/.test(adAccessSrc) && /function ensureAdUnitsLoaded\(\): void/.test(adAccessSrc));
ok('admin: Payment Settings exposes the ad units behind an edit lock', /AdMob ad units — locked/.test(commerceEditorSrc) && /toggleAdLock/.test(commerceEditorSrc) && /no new build is needed/i.test(commerceEditorSrc));
ok('admin: the ads card shows the live unit and where it came from', /label="Banner unit \(live\)"/.test(adminSettingsSrc) && /getAdUnitSource\('banner'\)/.test(adminSettingsSrc) && /Ad unit serving type/.test(adminSettingsSrc));
ok('banner: a repointed unit id is retried instead of inheriting the old verdict', /const \[deadFor, setDeadFor\] = useState\(''\);/.test(bannerSrc) && /setDeadFor\(bannerUnit\);/.test(bannerSrc));

// — the CI init script must not be able to brick a release build —
const ciWorkflowSrc = readFileSync(resolve(here, '../../../.github/workflows/build-expo-aab.yml'), 'utf8');
const groovyBlock = (() => {
  const s = ciWorkflowSrc.indexOf("cat > ci-signing.gradle <<'GROOVY'");
  const e = ciWorkflowSrc.indexOf('GROOVY', s + 34);
  return s < 0 ? ciWorkflowSrc : ciWorkflowSrc.slice(s, e);
})();
ok('ci: the R8 block reads rootDir from the project, never from the AGP extension', !/File\(a\.rootDir|new File\(a\.rootDir|a\.getDefaultProguardFile|proj\.getDefaultProguardFile/.test(groovyBlock) && groovyBlock.includes('new File(proj.rootDir.parentFile') && groovyBlock.includes('proj.findProperty(') && !/\(project\.findProperty\(/.test(groovyBlock));
ok('ci: R8 setup is wrapped so a failure still produces the proven unminified build', ciWorkflowSrc.includes('} catch (Throwable t) {') && /catch \(Throwable t\)[\s\S]{0,260}minifyEnabled = false/.test(ciWorkflowSrc));
ok('ci: keep file is resolved next to the gradle root, where mobile/ci-r8-keep.pro lives', ciWorkflowSrc.includes("'ci-r8-keep.pro'") && readFileSync(resolve(here, '../../ci-r8-keep.pro'), 'utf8').includes('-dontobfuscate'));
ok('ci: enable_r8 still defaults to off and the versionCode override survives', /default: 'off'/.test(ciWorkflowSrc) && ciWorkflowSrc.includes('version_code:') && ciWorkflowSrc.includes('-PciEnableR8=${R8_FLAG}'));

ok('ci: R8 is requested for the :app module only, never for library subprojects', ciWorkflowSrc.includes("proj.path == ':app'") && ciWorkflowSrc.includes('-PciEnableR8=${R8_FLAG}'));
ok('ci: android.enableMinifyInReleaseBuilds stays false so RN does not shrink react-native-svg', /-Pandroid\.enableMinifyInReleaseBuilds=false/.test(ciWorkflowSrc) && !/-Pandroid\.enableMinifyInReleaseBuilds=\$\{R8_FLAG\}/.test(ciWorkflowSrc));

ok('ads: the orphaned AdMob-error prefix is stripped so the readout prints it once', adsSrc.includes(".replace(/^\\s*admob\\s+error\\s*[:\\-–]?\\s*/i, '')"));
ok('ci: the AAB mapping probe opens the bundle itself, so a missing entry is proven not assumed', ciWorkflowSrc.includes("zipfile.ZipFile('../../expo-release-bundle.aab')") && ciWorkflowSrc.includes("AAB entries matching 'mapping'") && ciWorkflowSrc.includes('minifyReleaseWithR8'));

// — the .web twin of an ads module must export everything screens import —
const adsWebSrc = readFileSync(resolve(libDir, 'ads.web.ts'), 'utf8');
const jobDetailSrc = readFileSync(resolve(here, '../../src/app/job/[id].tsx'), 'utf8');
const adsExportNames = (src) => new Set([...src.matchAll(/^export (?:async )?(?:function|const|type) ([A-Za-z0-9_]+)/gm)].map((m) => m[1]));
const adsNativeExports = adsExportNames(adsSrc);
const adsWebExports = adsExportNames(adsWebSrc);
const adsConsumerSrc = [bannerSrc, adminSettingsSrc, jobDetailSrc].join('\n');
const adsRequested = [...adsConsumerSrc.matchAll(/import \{([^}]*)\} from '@\/lib\/ads'/g)]
  .flatMap((m) => m[1].split(','))
  .map((n) => n.trim())
  .filter((n) => n && !n.startsWith('type '));
ok('ads: every screen import exists in the native module', adsRequested.every((n) => adsNativeExports.has(n)), adsRequested.filter((n) => !adsNativeExports.has(n)).join(', '));
ok('ads: the web twin exports every name a screen imports (tsc cannot see this file)', adsRequested.every((n) => adsWebExports.has(n)), 'MISSING ON WEB: ' + adsRequested.filter((n) => !adsWebExports.has(n)).join(', '));
ok('ads: the web twin never touches the native SDK', !/require\('react-native-google-mobile-ads'\)|from 'react-native-google-mobile-ads'/.test(adsWebSrc));
ok('banner: tier lookup is cached per account', /cached && cached\.userId === userId/.test(adAccessSrc));
ok('banner: parallel screens share one query', /inflight = inflight \?\? loadTierInfo\(\)/.test(adAccessSrc));
ok('banner: a purchase drops the cache', plansSrc.includes('invalidateAdsCache();'));

const bannerSlots = {
  'job feed': 'src/app/(tabs)/index.tsx',
  'saved jobs': 'src/app/(tabs)/saved.tsx',
  'applied jobs': 'src/app/applied-jobs.tsx',
  'job detail': 'src/app/job/[id].tsx',
  'recruiter home': 'src/app/recruiters.tsx',
  'candidates list': 'src/app/candidates.tsx',
  'my vacancies': 'src/app/recruiter-vacancies.tsx',
  'contact requests': 'src/app/recruiter-contact-requests.tsx',
};
for (const [label, file] of Object.entries(bannerSlots)) {
  const src = readFileSync(resolve(here, '../..', file), 'utf8');
  ok(`${label}: mounts a real banner`, /<BannerAd[\s>]/.test(src));
  ok(`${label}: imports the banner slot`, src.includes("import { BannerAd } from '@/components/BannerAd';"));
}
// nothing may open the SDK directly and skip the gate
const adScreens = Object.values(bannerSlots).map((file) => readFileSync(resolve(here, '../..', file), 'utf8'));
ok('no screen bypasses the gate with its own ad view', !adScreens.some((src) => /react-native-google-mobile-ads/.test(src)));

// money, forms and staff tools stay ad-free on purpose: no banner may sit next
// to a Pay button, inside a vacancy form, or on an Admin console screen.
for (const clean of [
  'src/app/(tabs)/plans.tsx',
  'src/app/(tabs)/profile.tsx',
  'src/app/post-vacancy.tsx',
  'src/app/my-profile.tsx',
  'src/app/admin/index.tsx',
  'src/app/admin/users.tsx',
  'src/app/admin/settings.tsx',
  'src/app/legal.tsx',
]) {
  ok(`${clean.split('/').pop()}: stays ad-free`, !/<BannerAd/.test(readFileSync(resolve(here, '../..', clean), 'utf8')));
}

// ── Recruiter + Admin fixes (owner ask) ────────────────────────────────
const myVacSrc = readFileSync(resolve(here, '../../src/app/recruiter-vacancies.tsx'), 'utf8');

// 1 · Candidates list: the "Sent to Admin — tap to see status" chip must BLINK.
ok('candidates: the sent-to-admin chip pulses instead of looking done', /const AnimatedChip = Animated\.createAnimatedComponent\(TouchableOpacity\)/.test(candSrc) && /Animated\.loop\(/.test(candSrc) && /isRequested && pulseAnim/.test(candSrc));
ok('candidates: the pulse restarts on every load / pull-to-refresh', /setRefreshTick\(\(n\) => n \+ 1\)/.test(candSrc) && /\[hasRequested, refreshTick, pulse\]/.test(candSrc));
ok('candidates: only a sent request pulses; a fresh request button stays still', /isRequested \? `contact-request-sent-\$\{c\.id\}` : `contact-request-\$\{c\.id\}`/.test(candSrc) && /requested\.length > 0/.test(candSrc));

// 2 · A recruiter sees their own new submission in "Pending Approval" at once.
ok('post-vacancy: the submission carries the poster mobile, not only the contact phone', vacancySrc.includes("mobile: form.phone.replace(/\\D/g, '').slice(-10)") && /p_collection_key: 'pending_jobs'/.test(vacancySrc));
ok('sql: a member sees their OWN pending vacancy by mobile, phone OR email', /pending_jobs'[\s\S]{0,700}normalize_app_mobile\(r\.payload->>'phone'\)/.test(sqlSrc) && /nullif\(lower\(trim\(coalesce\(r\.payload->>'email', ''\)\)\), ''\)/.test(sqlSrc));
ok('sql: pending visibility is still an owner match, never the whole queue', /where r\.collection_key = 'pending_jobs'\n        and exists \(/.test(sqlSrc) && !/where r\.collection_key = 'pending_jobs'\n(?!.*and exists)/.test(sqlSrc.split('else')[0]));
ok('my-vacancies: the pending empty state promises the row appears immediately', /appears here the moment you post it/.test(myVacSrc));

// 3 · Own vacancies: never locked from the poster, and the poster may delete them.
ok('job detail: the poster is never locked out of their own vacancy', /const isOwner =/.test(jobSrc) && /const contactVisible = revealedNow \|\| isOwner \|\| Boolean\(extras\.phone\)/.test(jobSrc) && /revealed\.includes\(job\.id\) \|\| isAdmin \|\| isOwner/.test(jobSrc) && /accessKind !== 'extra' \|\| revealedNow \|\| isOwner/.test(jobSrc));
ok('job detail: ownership is measured from the account number/email, never the role flag', /ownerDigits\.length === 10 && jobDigits\.length >= 10/.test(jobSrc) && !/const isOwner = profile\?\.role/.test(jobSrc));
ok('my-vacancies: delete is offered on BOTH live and pending cards', /delBtn\(job as \{ id: string; title\?: string \}, 'jobs', 'live'\)/.test(myVacSrc) && /delBtn\(row, 'pending_jobs', 'pending'\)/.test(myVacSrc) && /p_collection_key: collection,/.test(myVacSrc));
ok('my-vacancies: deleting asks first and uses a destructive action', /Delete this vacancy\?/.test(myVacSrc) && /style: 'destructive'/.test(myVacSrc) && /This cannot be undone/.test(myVacSrc));
ok('my-vacancies: the pending card shows the poster their own hiring contact', /Your hiring contact:/.test(myVacSrc) && /row\.contactPerson/.test(myVacSrc));
ok('sql: a member may delete their own vacancy, pending or live — nobody elses', /p_collection_key in \('deletion_requests', 'contact_requests', 'pending_jobs'\) and v_owns_existing/.test(sqlSrc) && /if p_collection_key = 'jobs' then\n      if not v_owns_number then return false; end if;/.test(sqlSrc));

// 5 · Admin approval cards open the whole vacancy before a decision is possible.
ok('approvals: a pending vacancy card is tappable', /testID=\{`approval-card-\$\{pend\.id\}`\}/.test(approvalsSrc) && /setOpenVac\(\(prev\) =>/.test(approvalsSrc));
ok('approvals: the expanded card shows role, salary, description and hiring contact', /title="VACANCY"/.test(approvalsSrc) && /label="CTC \/ Salary"/.test(approvalsSrc) && /label="Description"/.test(approvalsSrc) && /title="HIRING CONTACT \(goes live on approval\)"/.test(approvalsSrc));
{
  // read the pending-vacancy card on its own terms: header closes, details open, THEN the buttons
  const vacCard = approvalsSrc.slice(approvalsSrc.indexOf('approval-card-'));
  const cardOrder = [
    vacCard.indexOf('</TouchableOpacity>'),
    vacCard.indexOf('{openVac[pend.id] ? ('),
    vacCard.indexOf('<View style={styles.actions}>'),
    vacCard.indexOf('Approve & Publish LIVE'),
  ];
  ok(
    'approvals: approve and reject sit OUTSIDE the tappable header, after the details block',
    /<\/TouchableOpacity>\n            \{openVac\[pend\.id\] \? \(/.test(approvalsSrc) &&
      /\) : null\}\n            <View style=\{styles\.actions\}>/.test(approvalsSrc) &&
      cardOrder.every((i) => i > 0) &&
      cardOrder.every((i, k) => k === 0 || i > cardOrder[k - 1]),
    JSON.stringify(cardOrder),
  );
}

// ══ JOB SEEKER "Complete Your Profile" warning (owner: false warning, exact list, refresh) ══
{
  const homeSrc = readFileSync(resolve(here, '../../src/app/(tabs)/index.tsx'), 'utf8');
  const profileLibSrc = readFileSync(resolve(libDir, 'profile.ts'), 'utf8');

  // 1 · the truth: a fresher who stored the pass-out year inside Education is COMPLETE.
  const fresher = {
    experienceType: 'fresher',
    desiredRole: 'Medical Representative',
    city: 'Bengaluru',
    state: 'Karnataka',
    education: [
      { course: 'B.Pharm', school: 'RR Smith', board: 'KL University', year: '2022' },
      { course: '12th', school: 'Sri Chaitanya', board: 'Intermediate', year: '2018' },
    ],
  };
  const acct = { name: 'Ravi Kumar', mobile: '9876543210', email: 'ravi@example.test' };
  const fresherMissing = missingRequiredLabels(fresher, acct);
  ok('profile: a pass-out year inside an Education entry counts as filled', fresherMissing.join('|') === '', fresherMissing.join('|'));
  ok('profile: latestEducationYear reads the newest qualification year', latestEducationYear(fresher) === '2022', latestEducationYear(fresher));
  ok('profile: a stored top-level year still counts', latestEducationYear({ passingYear: '2021', education: [{ year: '2019' }] }) === '2021');
  ok('profile: a non-year value is not treated as a year', latestEducationYear({ passingYear: '2024/25', education: [] }) === '');
  const fresherBlank = missingRequiredLabels({ experienceType: 'fresher', desiredRole: 'MR', city: 'X', state: 'Y' }, acct);
  ok('profile: a fresher with no education at all IS told Education + Year of passing', fresherBlank.includes('Education') && fresherBlank.includes('Year of passing'), fresherBlank.join('|'));
  ok('profile: the warning never invents a field the app does not collect', !/short: '(Resume|Photo|ID proof)'/.test(profileLibSrc));
  const shorts = profileLibSrc.match(/short: '[^']*'/g) || [];
  ok('profile: every gap has a short banner label of at most 3 words', shorts.length >= 12 && shorts.every((x) => x.replace(/^short: '|'$/g, '').split(' ').length <= 3), String(shorts.length));
  ok('profile: pickSeekerAccount prefers the Job Seeker row of a two-account member', pickSeekerAccount([{ role: 'recruiter' }, { role: 'seeker' }])?.role === 'seeker' && pickSeekerAccount([{ role: 'recruiter' }])?.role === 'recruiter');

  // 2 · the warning refreshes, and it names exactly what is empty.
  ok('home: the profile check re-runs on focus and on pull-to-refresh', /useFocusEffect\(/.test(homeSrc) && (homeSrc.match(/void loadGaps\(\);/g) || []).length >= 2 && /onRefresh=\{\(\) => \{[\s\S]{0,220}void loadGaps\(\);/.test(homeSrc) && !/const \[gaps, setGaps\][\s\S]{0,400}useEffect\(\(\) => \{[\s\S]{0,200}list_auth_profiles_for_current_user/.test(homeSrc));
  ok('home: the gap list is the seeker account, not whichever row came back first', /pickSeekerAccount\(rows\)/.test(homeSrc));
  ok('home: the warning names every missing field, untruncated', /Missing: \{gaps\.join\(', '\)\}/.test(homeSrc) && !/gaps\.slice\(0, 4\)/.test(homeSrc) && !/\+\\$\{gaps\.length - 4\} more/.test(homeSrc));
  ok('home: a failed read hides the warning instead of nagging', /setGaps\(\[\]\);/.test(homeSrc) && /A failed read must never nag/.test(homeSrc));
  ok('home: the banner only exists while something is missing, and is tappable', /gaps && gaps\.length > 0 \? \(/.test(homeSrc) && /testID="profile-complete-prompt"/.test(homeSrc) && /router\.push\('\/my-profile'\)/.test(homeSrc));
  ok('home: the sub-line counts the fields', /required field\{gaps\.length === 1 \? '' : 's'\}/.test(homeSrc));
  ok('my-profile: the same exact list appears on the profile screen', /Missing: \{missingShort\.join\(', '\)\}/.test(profileSrc) && /testID="profile-missing-list"/.test(profileSrc) && /missingRequiredLabels\(record, account\)/.test(profileSrc));
  ok('my-profile: completeness is judged on the same record the banner uses', /const status = profileStatus\(record, account\)/.test(profileSrc));
}

// ══ APPLY unlocks only AFTER the recruiter contact is revealed (ad or plan) ══
{
  const jobApplySrc = jobSrc;
  ok('apply: an unrevealed contact stops the application', /if \(!contactReady\) \{/.test(jobApplySrc) && /Reveal the contact before applying/.test(jobApplySrc));
  ok('apply: the free route is one real rewarded ad, then the application continues', /Watch Ad to Reveal & Apply/.test(jobApplySrc) && /unlockContact\(\(\) => void onApply\(\)\)/.test(jobApplySrc) && /onPress: \(\) => void unlockContact\(\(\) => void onApply\(channel\)\)/.test(jobApplySrc));
  ok('apply: the paid route reveals directly, no ad', /Unlock Contact, then Apply/.test(jobApplySrc) && /text: tier === 'free' \? 'Watch Real Ad & Reveal' : 'Reveal Contact'/.test(jobApplySrc));
  ok('apply: Upgrade Plan is offered from inside the apply gate', /\{ text: 'Upgrade Plan', onPress: \(\) => router\.push\('\/\(tabs\)\/plans'\) \}/.test(jobApplySrc));
  ok('apply: no dead-end "Locked" alert is left in the job page', !/Alert\.alert\('Locked',/.test(jobApplySrc));
  ok('apply: a reveal earned in the same tap counts (no double tap)', /const contactReady = contactVisible \|\| revealedRef\.current/.test(jobApplySrc) && /revealedRef\.current = true/.test(jobApplySrc));
  // Billing / AdMob logic untouched: rewarded must still be EARNED, plan limit still enforced.
  ok('ads: rewarded unlock still requires an earned reward', /showRewardedAd\(\)/.test(jobApplySrc) && /!== 'earned'/.test(jobApplySrc));
  ok('apply: the real interstitial still plays before the handoff', /await showInterstitialAd\(\)/.test(jobApplySrc));
}

// ══ RECRUITER: job card + job detail are recruiter-shaped (owner fix 3) ══
{
  const dashSrc = readFileSync(resolve(here, '../../src/app/recruiters.tsx'), 'utf8');
  const panel = jobSrc.slice(jobSrc.indexOf('RECRUITER VIEW (owner fix 3)'), jobSrc.indexOf('{/* CONTACT — locked behind REAL AdMob'));
  ok('job detail: recruiter view exists and the seeker sections are hidden from recruiters', /isRecruiterView \? \(\n          <Section title=\{isOwner \? 'Your vacancy'/.test(jobSrc) && /!isRecruiterView \? \(/.test(jobSrc));
  ok('job detail: the recruiter panel has no Apply / Reveal / plan CTA', panel.length > 400 && !/Apply Now/.test(panel) && !/Reveal Contact/.test(panel) && !/\(tabs\)\/plans/.test(panel) && !/unlockContact\(/.test(panel), String(panel.length));
  ok('job detail: the recruiter panel shows live-vs-pending status and its own counts', /● LIVE/.test(panel) && /● PENDING/.test(panel) && /Your contact requests/.test(panel) && /Anonymous candidates/.test(panel));
  ok('job detail: Edit and Manage replace the seeker buttons', /testID="recruiter-edit-vacancy"/.test(panel) && /testID="recruiter-manage-vacancies"/.test(panel) && /pathname: '\/post-vacancy'/.test(panel) && /collection: 'jobs'/.test(panel));
  ok('job detail: the recruiter view never unlocks a stranger\'s contact', panel.includes('hiring contacts are not\n                  revealed on the recruiter view'));
  ok('job detail: recruiter view comes from the resolved tab-bar role', /const isRecruiterView =\n    role === 'recruiter' \|\| \(role == null &&/.test(jobSrc));
  ok('job detail: the recruiter\'s own quota line is replaced by listing context', /Recruiter view • \{isOwner/.test(jobSrc));
  ok('my-vacancies: BOTH live and pending cards get an Edit action', /editBtn\(job as \{ id: string; title\?: string \}, 'jobs', 'live'\)/.test(myVacSrc) && /editBtn\(row, 'pending_jobs', 'pending'\)/.test(myVacSrc) && /testID=\{'edit-' \+ tag \+ '-' \+ row\.id\}/.test(myVacSrc));
  ok('my-vacancies: the screen is recruiter-shaped — no seeker CTA anywhere inside it', !/Apply Now|Reveal Contact|\(tabs\)\/plans/.test(myVacSrc));
  ok('my-vacancies: approval status is spelled out on the card', /⏳ PENDING — Submitted/.test(myVacSrc) && /● LIVE to Job Seekers/.test(myVacSrc));
  ok('my-vacancies: the real contact-request counts head the screen', /Contact requests sent/.test(myVacSrc) && /Awaiting Admin/.test(myVacSrc) && /list_recruiter_contact_requests/.test(myVacSrc));
  ok('dashboard: a vacancy row gets its own Edit pill', /testID=\{'edit-vacancy-' \+ String\(row\.id\)\}/.test(dashSrc) && /collection: live \? 'jobs' : 'pending_jobs'/.test(dashSrc));
  ok('dashboard: no Job Seeker plan tile was added for recruiters', !/\(tabs\)\/plans/.test(dashSrc));
  ok('post-vacancy: an edit saves through the owner-checked RPC', /rpc\('update_own_vacancy'/.test(vacancySrc) && /p_record_id: editId/.test(vacancySrc) && /p_patch: patch,/.test(vacancySrc) && /const patch = patchFromForm\(form, otherRole\)/.test(vacancySrc));
  ok('post-vacancy: an unchanged contact number is left exactly as stored', /if \(loadedPhoneRef\.current && tappedNumber === loadedPhoneRef\.current\)/.test(vacancySrc) && /delete patch\.phone;/.test(vacancySrc));
  ok('post-vacancy: another member\'s vacancy is never opened for editing', /'Not your vacancy'/.test(vacancySrc) && /myNumbersRef\.current\.includes\(storedNumber\)/.test(vacancySrc));
  ok('post-vacancy: edit mode loads the record through the same list RPC it came from', /useLocalSearchParams<EditParams>/.test(vacancySrc) && /p_collection_key: editCollection/.test(vacancySrc) && /Vacancy not found/.test(vacancySrc));
  ok('post-vacancy: a live edit says approval is not repeated (owner ruling: instant publish)', /Admin approval is not repeated for a live listing/.test(vacancySrc) && /Save Changes/.test(vacancySrc));

  // server side of the same fix
  const fn = sqlSrc.slice(sqlSrc.indexOf('create or replace function public.update_own_vacancy('));
  const body = fn.slice(0, fn.indexOf('$function$', fn.indexOf('$function$') + 10));
  ok('sql: recruiter edits are owner-checked by number, never by a shared company email', /a\.mobile = public\.normalize_app_mobile\(v_existing->>'mobile'\)/.test(body) && !/a\.email = lower/.test(body));
  ok('sql: only vacancy fields are accepted — verified/status/postedBy/id cannot be forged', /array\['title','company','division','hq','state','exp','ctc','qual','type','desc',/.test(body) && !/'verified'/.test(body) && !/'postedBy'/.test(body) && /return 'not_owner';/.test(body));
  ok('sql: an empty value cannot erase a field, and the contact number stays valid', /btrim\(coalesce\(p_patch ->> k, ''\)\) <> ''/.test(body) && /return 'bad_phone';/.test(body));
  ok('sql: an edit merges into the stored payload and stamps editedAt', /v_existing \|\| \(v_patch \|\| jsonb_build_object\('id', v_record_id, 'editedAt'/.test(body));
  ok('sql: the RPC is exposed to signed-in members and to no anonymous role', /grant execute on function public\.update_own_vacancy\(text, text, jsonb\) to authenticated;/.test(sqlSrc) && !/to anon/.test(sqlSrc.slice(sqlSrc.indexOf('grant execute on function public.update_own_vacancy'), sqlSrc.indexOf('grant execute on function public.update_own_vacancy') + 200)));
  ok('sql: NO new applicant-count function was invented (owner ruling: existing data only)', !/function public\.[a-z_]*application_count|function public\.[a-z_]*applicant/.test(sqlSrc));
  ok('apply: a genuinely incomplete profile is still stopped, and named', /const missing = missingProfileFields\(profile\)/.test(jobSrc) && /Recruiters only shortlist complete profiles\. Please add: \$\{missing\.join\(', '\)}/.test(jobSrc) && /text: 'Complete Profile', onPress: \(\) => router\.push\('\/my-profile'\)/.test(jobSrc));
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
