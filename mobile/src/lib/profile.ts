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
  /** Short instruction shown to the member. */
  hint: string;
  /** True when this missing field blocks applying (a required field). */
  blocking: boolean;
};

type ProfileCheck = {
  key: string;
  label: string;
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

/** Resume may arrive from the web upload (resumeName) or an app link (resumeUrl). */
const hasResume = (p: ProfileRecord): boolean =>
  Boolean(text(p.resumeName) || text(p.resumeUrl) || text(p.resumeLink));

const allChecks = (
  p: ProfileRecord | null | undefined,
  account: { name?: string | null; mobile?: string | null; email?: string | null } = {},
): ProfileCheck[] => {
  const profile = (p ?? {}) as ProfileRecord;
  const experienced = text(profile.experienceType) === 'experienced';
  const fresher = text(profile.experienceType) === 'fresher';
  const name = text(account.name);
  const mobile = text(account.mobile).replace(/[^0-9]/g, '').slice(-10);

  const checks: ProfileCheck[] = [
    { key: 'name', label: 'Full Name', hint: 'Add your full name in Profile.', required: true, missing: name.length < 3 },
    { key: 'mobile', label: 'Mobile number', hint: 'Add your 10-digit mobile number in Profile.', required: true, missing: mobile.length !== 10 },
    { key: 'email', label: 'Email ID', hint: 'Add your email ID in Profile.', required: true, missing: text(account.email).length === 0 },
    { key: 'experienceType', label: 'Fresher / Experienced', hint: 'Tell us whether you are a Fresher or Experienced.', required: true, missing: !fresher && !experienced },
    { key: 'desiredRole', label: 'Required role / designation', hint: 'Add the job role you are targeting (e.g. MR, ASM).', required: true, missing: text(profile.desiredRole).length === 0 },
    { key: 'location', label: 'City', hint: 'Add your city in Profile → Personal details.', required: true, missing: text(profile.city).length === 0 },
    { key: 'state', label: 'State', hint: 'Add your state in Profile → Personal details.', required: true, missing: text(profile.state).length === 0 },
    { key: 'education', label: 'Education details', hint: 'Add at least one education qualification (degree / diploma / 12th).', required: true, missing: !hasList(profile.education) && text(profile.qualification).length === 0 },
  ];

  if (experienced) {
    checks.push(
      { key: 'currentCompany', label: 'Current company', hint: 'Add your current company in Profile → Experience.', required: true, missing: text(profile.currentCompany).length === 0 },
      { key: 'currentRole', label: 'Current role', hint: 'Add your current designation in Profile → Experience.', required: true, missing: text(profile.currentRole).length === 0 },
    );
  }

  if (fresher) {
    checks.push({ key: 'passingYear', label: 'Year of passing / graduation', hint: 'Add your passing year so recruiters can shortlist freshers.', required: true, missing: text(profile.passingYear).length === 0 });
  }

  // Optional but strongly encouraged — never blocks an application.
  checks.push(
    { key: 'resume', label: 'Resume / CV', hint: 'Add your resume (uploaded file or a Google Drive link) in Profile → Personal details.', required: false, missing: !hasResume(profile) },
    { key: 'expectedPackage', label: 'Expected salary / package', hint: 'Add your expected package so matching vacancies reach you.', required: false, missing: text(profile.expectedPackage).length === 0 },
    { key: 'noticePeriod', label: 'Notice period', hint: 'Add your notice period / earliest joining date.', required: false, missing: text(profile.noticePeriod).length === 0 },
  );

  return checks;
};

const toGap = (c: ProfileCheck): ProfileGap => ({
  key: c.key,
  label: c.label,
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

/** Has the member filled ANYTHING? (used to decide the first-login redirect) */
export const profileLooksEmpty = (p: ProfileRecord | null | undefined): boolean => {
  const profile = (p ?? {}) as ProfileRecord;
  const meaningful = Object.entries(profile).filter(
    ([key, value]) => key !== 'updatedAt' && (text(value).length > 0 || hasList(value) || hasResume(profile)),
  );
  return meaningful.length === 0;
};
