/**
 * Job Seeker profile completeness — single source of truth.
 *
 * Used by:
 *  • my-profile.tsx        → completeness card + what is still missing
 *  • (tabs)/index.tsx      → the "complete your profile" prompt after login
 *  • job/[id].tsx          → gate before applying (WhatsApp / Email / contact)
 *
 * Blocking gaps are the fields a recruiter genuinely needs to shortlist someone.
 * Optional gaps are encouraged but never block an application.
 */

export type ProfileRecord = Record<string, unknown>;

export type ProfileGap = {
  key: string;
  label: string;
  /** Two or three words — the Home page banner lists these, so they must not wrap. */
  short: string;
  /** Short instruction shown to the member. */
  hint: string;
  /** True when this missing field blocks applying (a required field). */
  blocking: boolean;
};

type ProfileCheck = {
  key: string;
  label: string;
  short: string;
  hint: string;
  /** Required fields block applications while missing; optional ones only nudge. */
  required: boolean;
  missing: boolean;
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const hasList = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.some((item) =>
    item && typeof item === 'object'
      ? Object.values(item as ProfileRecord).some((v) => text(v).length > 0)
      : text(item).length > 0,
  );

/**
 * The year a member actually passed, from wherever it is stored.
 *
 * The Profile screen collects the passing year INSIDE each education entry — there has
 * never been a separate top-level input — while website-written rows store the flat
 * `passingYear`. Reading only the flat key left a fresher who HAD entered the year
 * permanently "incomplete", which is the reported Home-page banner that never clears.
 * Either source satisfies the check.
 */
export const latestEducationYear = (p: ProfileRecord | null | undefined): string => {
  const profile = (p ?? {}) as ProfileRecord;
  const flat = text(profile.passingYear);
  if (/^\d{4}$/.test(flat)) return flat;
  const entries = Array.isArray(profile.education) ? (profile.education as unknown[]) : [];
  const years = entries
    .map((e) => text(e && typeof e === 'object' ? (e as ProfileRecord).year : e))
    .filter((y) => /^\d{4}$/.test(y));
  if (years.length) return years.sort()[years.length - 1];
  const qualYear = text(profile.qualification).match(/\b(?:19|20)\d{2}\b/);
  return qualYear ? qualYear[0] : '';
};

/**
 * The Job Seeker account row when one auth user holds several (a member can own both a
 * Job Seeker and a Recruiter account, and list_auth_profiles_for_current_user returns
 * every one of them ordered by creation). Reading rows[0] can therefore evaluate the
 * WRONG account and report gaps for fields the member has already filled.
 */
export const pickSeekerAccount = <T extends { role?: string | null }>(
  rows: readonly T[] | null | undefined,
): T | null => {
  const list = Array.isArray(rows) ? rows : [];
  return list.find((r) => r && String(r.role ?? '') === 'seeker') ?? list[0] ?? null;
};

const allChecks = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): ProfileCheck[] => {
  const profile = (p ?? {}) as ProfileRecord;
  const experienced = text(profile.experienceType) === 'experienced';
  const fresher = text(profile.experienceType) === 'fresher';
  const name = text(account.name);
  const mobile = text(account.mobile).replace(/[^0-9]/g, '').slice(-10);
  const passingYear = latestEducationYear(profile);

  const checks: ProfileCheck[] = [
    { key: 'name', label: 'Full Name', short: 'Name', hint: 'Add your full name in Profile.', required: true, missing: name.length < 3 },
    { key: 'mobile', label: 'Mobile number', short: 'Mobile', hint: 'Add your 10-digit mobile number in Profile.', required: true, missing: mobile.length !== 10 },
    { key: 'email', label: 'Email ID', short: 'Email', hint: 'Add your email ID in Profile.', required: true, missing: text(account.email).length === 0 },
    { key: 'experienceType', label: 'Fresher / Experienced', short: 'Fresher or Experienced', hint: 'Tell us whether you are a Fresher or Experienced.', required: true, missing: !fresher && !experienced },
    { key: 'desiredRole', label: 'Required role / designation', short: 'Required role', hint: 'Add the job role you are targeting (e.g. MR, ASM).', required: true, missing: text(profile.desiredRole).length === 0 },
    { key: 'location', label: 'City', short: 'City', hint: 'Add your city in Profile → Personal details.', required: true, missing: text(profile.city).length === 0 },
    { key: 'state', label: 'State', short: 'State', hint: 'Add your state in Profile → Personal details.', required: true, missing: text(profile.state).length === 0 },
    { key: 'education', label: 'Education details', short: 'Education', hint: 'Add at least one education qualification (degree / diploma / 12th).', required: true, missing: !hasList(profile.education) && text(profile.qualification).length === 0 },
  ];

  if (experienced) {
    checks.push(
      { key: 'currentCompany', label: 'Current company', short: 'Current company', hint: 'Add your current company in Profile → Experience.', required: true, missing: text(profile.currentCompany).length === 0 },
      { key: 'currentRole', label: 'Current role', short: 'Current role', hint: 'Add your current designation in Profile → Experience.', required: true, missing: text(profile.currentRole).length === 0 },
    );
  }

  if (fresher) {
    // Satisfied by the flat key OR the year entered on any education entry — see
    // latestEducationYear(): the Profile screen only ever asked for it per qualification.
    checks.push({ key: 'passingYear', label: 'Year of passing / graduation', short: 'Year of passing', hint: 'Add your passing year so recruiters can shortlist freshers.', required: true, missing: !/^\d{4}$/.test(passingYear) });
  }

  // Optional but strongly encouraged — never blocks an application.
  checks.push(
    { key: 'expectedPackage', label: 'Expected salary / package', short: 'Expected salary', hint: 'Add your expected package so matching vacancies reach you.', required: false, missing: text(profile.expectedPackage).length === 0 },
    { key: 'noticePeriod', label: 'Notice period', short: 'Notice period', hint: 'Add your notice period / earliest joining date.', required: false, missing: text(profile.noticePeriod).length === 0 },
  );

  return checks;
};

const toGap = (c: ProfileCheck): ProfileGap => ({
  key: c.key,
  label: c.label,
  short: c.short,
  hint: c.hint,
  blocking: c.required,
});

/**
 * Missing fields only — blocking ones first.
 *
 * @param p      the seeker's `app_accounts.profile` jsonb (may be null/empty)
 * @param account { name, mobile, email } from the auth-linked profile row
 */
export const seekerGaps = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): ProfileGap[] => allChecks(p, account).filter((c) => c.missing).map(toGap);

export type ProfileStatus = {
  percent: number;
  blockingGaps: ProfileGap[];
  optionalGaps: ProfileGap[];
  complete: boolean;
};

/**
 * Exact list of genuinely-missing REQUIRED fields, in the order the Profile screen
 * collects them, as short labels: ['Year of passing', 'Education'] →
 * the Home page renders "Missing: Year of passing, Education".
 */
export const missingRequiredLabels = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): string[] => profileStatus(p, account).blockingGaps.map((g) => g.short);

/** Same gaps, but addressed to the member: label + the field's own hint. */
export const missingRequiredDetail = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): ProfileGap[] => profileStatus(p, account).blockingGaps;

export const profileStatus = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): ProfileStatus => {
  const checks = allChecks(p, account);
  const missing = checks.filter((c) => c.missing);
  const blockingGaps = missing.filter((c) => c.required).map(toGap);
  const optionalGaps = missing.filter((c) => !c.required).map(toGap);
  const filled = checks.length - missing.length;
  return {
    percent: checks.length === 0 ? 100 : Math.round((filled / checks.length) * 100),
    blockingGaps,
    optionalGaps,
    complete: blockingGaps.length === 0,
  };
};
