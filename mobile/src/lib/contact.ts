import { Alert, Linking, Platform } from 'react-native';

/**
 * One place for every "reach this person" action in the app.
 *
 * Before this module, Call / WhatsApp / Email URLs were hand-built in five
 * screens with five slightly different (and slightly wrong) rules: some forgot
 * to strip an existing +91, some dialled a number that had spaces in it, and
 * each screen wrote its own greeting. Every role now shares these helpers so a
 * phone number, an email address and a prefilled message behave identically in
 * Admin, Recruiter and Job Seeker screens.
 */

export const APP_NAME = 'Pharma Jobs Sales';
export const APP_URL = 'https://pharmajobssales.in';
/**
 * The Admin inbox members must reach. Single source for the whole app —
 * this is the address the admin account actually signs in with
 * (public.app_admins.email), so anything sent here is read by Admin.
 */
export const SUPPORT_EMAIL = 'akhildivakara@gmail.com';

/** Digits only, Indian 10-digit form: strips +91 / 0 / spaces / dashes. */
export const mobileDigits = (value?: string | null): string => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
};

export const isValidMobile = (value?: string | null): boolean => /^\d{10}$/.test(mobileDigits(value));

export const isValidEmail = (value?: string | null): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim());

/** The candidate's saved number — column first, then anything in the profile. */
export const bestMobile = (...candidates: Array<string | null | undefined>): string => {
  for (const candidate of candidates) {
    if (isValidMobile(candidate)) return mobileDigits(candidate);
  }
  return '';
};

/** The candidate's saved email — column first, then anything in the profile. */
export const bestEmail = (...candidates: Array<string | null | undefined>): string => {
  for (const candidate of candidates) {
    const value = String(candidate ?? '').trim();
    if (isValidEmail(value)) return value;
  }
  return '';
};

export const telUrl = (mobile: string): string => `tel:+91${mobileDigits(mobile)}`;

export const waUrl = (mobile: string, message: string): string =>
  `https://wa.me/91${mobileDigits(mobile)}?text=${encodeURIComponent(message)}`;

export const mailtoUrl = (email: string, subject: string, body: string): string =>
  `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** Opens a URL, telling the member when the device cannot handle it. */
export const openContactUrl = (url: string, failure: string): void => {
  if (!url) {
    Alert.alert('Not available', failure);
    return;
  }
  if (Platform.OS === 'web') {
    if (url.startsWith('mailto:')) {
      window.location.href = url;
      return;
    }
    window.open(url, '_blank', 'noopener');
    return;
  }
  Linking.openURL(url).catch(() => Alert.alert('Cannot open', failure));
};

export const call = (mobile?: string | null, fallback = 'No saved mobile number for this person.'): void => {
  const digits = mobileDigits(mobile);
  if (!isValidMobile(digits)) {
    Alert.alert('Call', fallback);
    return;
  }
  openContactUrl(telUrl(digits), 'No dialer is available on this device.');
};

export const whatsapp = (
  mobile: string | null | undefined,
  message: string,
  fallback = 'No saved WhatsApp number for this person.',
): void => {
  const digits = mobileDigits(mobile);
  if (!isValidMobile(digits)) {
    Alert.alert('WhatsApp', fallback);
    return;
  }
  openContactUrl(waUrl(digits, message), 'WhatsApp could not be opened.');
};

export const email = (
  address: string | null | undefined,
  subject: string,
  body: string,
  fallback = 'No valid email address is saved for this person.',
): void => {
  if (!isValidEmail(address)) {
    Alert.alert('Email', fallback);
    return;
  }
  openContactUrl(mailtoUrl(address as string, subject, body), 'No mail app is available on this device.');
};

/** True when a member can be reached by any channel — hides empty button rows. */
export const canReach = (mobile?: string | null, emailAddress?: string | null): boolean =>
  isValidMobile(mobile) || isValidEmail(emailAddress);

const greet = (name?: string | null): string =>
  name && name.trim() ? `Dear ${name.trim()},` : 'Dear Sir/Madam,';

/**
 * The respectful Indian form used when a Job Seeker writes to an employer:
 * the contact person's name followed by "Sir" ("Dear Santhosh Sir,"). Bare
 * "Dear Santhosh," read as too familiar for a first contact, and when the
 * posting has no contact name it falls back to "Dear Sir/Madam,". An existing
 * Sir/Madam suffix on the stored name is never doubled.
 */
export const greetSir = (name?: string | null): string => {
  const clean = String(name ?? '')
    .trim()
    .replace(/[\s,]+(sir|madam|ma'am|mr\.?|mrs\.?|ms\.?)$/i, '')
    .trim();
  return clean ? `Dear ${clean} Sir,` : 'Dear Sir/Madam,';
};

const signOff = (from?: string | null): string =>
  `${APP_NAME} • ${APP_URL}${from ? `\n(${from})` : ''}`;

/* ── Job Seeker → employer ──────────────────────────────────────────────────*/

/**
 * The polite first message a seeker sends when tapping Call HR / WhatsApp.
 * Deliberately formal: the reported wording ("Hi … I saw your vacancy") read
 * as too casual for a first contact with an employer.
 */
export const seekerToHrMessage = (input: {
  contactPerson?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  candidateName?: string | null;
}): string =>
  [
    // No contact name on the posting → the respectful default the brief asked
    // for ("Dear Sir/Madam,"), never a casual "Hi".
    greetSir(input.contactPerson),
    '',
    `I came across the ${input.jobTitle || 'open'} position${input.company ? ` at ${input.company}` : ''} published on ${APP_NAME}, and I am very interested in applying for it.`,
    '',
    `My name is ${input.candidateName || 'the applicant'} and my complete profile is available on ${APP_NAME}. I would be grateful if you could spare a moment to review it and let me know the next steps.`,
    '',
    'Thank you for your time and consideration.',
    signOff(),
  ].join('\n');

/** Subject line for the seeker's application email. */
export const seekerEmailSubject = (input: {
  candidateName?: string | null;
  jobTitle?: string | null;
  company?: string | null;
}): string =>
  `Application for ${input.jobTitle || 'the advertised role'}${input.company ? ` at ${input.company}` : ''} — ${APP_NAME}`;

/* ── Recruiter → candidate (after Admin approval) ───────────────────────────*/

/**
 * A recruiter reaching out to an approved candidate. Carries everything the
 * brief asked for: candidate name, job title + details, the app name and a
 * link back to the listing.
 */
export const recruiterToCandidateMessage = (input: {
  candidateName?: string | null;
  recruiterName?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  location?: string | null;
  salary?: string | null;
  experience?: string | null;
  jobUrl?: string | null;
}): string =>
  [
    greet(input.candidateName),
    '',
    `Greetings from ${input.company || APP_NAME}. I am ${input.recruiterName || 'the recruiting manager'} and I reviewed your profile on ${APP_NAME}.`,
    '',
    `We have an opening that matches your experience:`,
    `• Position: ${input.jobTitle || '—'}`,
    input.location ? `• Location: ${input.location}` : undefined,
    input.salary ? `• Salary: ${input.salary}` : undefined,
    input.experience ? `• Experience: ${input.experience}` : undefined,
    '',
    `If you are interested, please reply here with your updated CV and a convenient time to speak.`,
    input.jobUrl ? `Job details: ${input.jobUrl}` : undefined,
    `You can also view the opening directly on our app: ${APP_URL}`,
    '',
    'Thank you,',
    signOff(input.recruiterName),
  ]
    .filter((line): line is string => line !== undefined)
    .join('\n');

export const recruiterToCandidateSubject = (input: {
  jobTitle?: string | null;
  company?: string | null;
}): string =>
  `Career opportunity${input.jobTitle ? `: ${input.jobTitle}` : ''}${input.company ? ` at ${input.company}` : ''} — ${APP_NAME}`;

/* ── Admin → member ─────────────────────────────────────────────────────────*/

/** Admin follow-up on a support ticket / contact request / account request. */
export const adminFollowupMessage = (input: {
  name?: string | null;
  topic?: string | null;
  ticketNo?: string | null;
}): string =>
  [
    greet(input.name),
    '',
    `This is the ${APP_NAME} support team regarding ${input.topic || 'your request'}${input.ticketNo ? ` (Ref: ${input.ticketNo})` : ''}.`,
    '',
    'We have your request with us and would like to help you complete it. Please reply with any details you have, and we will action it right away.',
    '',
    'Thank you,',
    signOff('Admin Team'),
  ].join('\n');

/**
 * Member → Admin ticket follow-up. This is the voice a Job Seeker or Recruiter
 * writes in — the opposite direction from adminFollowupMessage, and deliberately
 * not reusing it: sending the Admin's own notice text back to the Admin made the
 * mail read like an admin memo instead of a request for help.
 */
export const seekerToAdminMessage = (input: {
  name?: string;
  mobile?: string;
  email?: string;
  ticketNo?: string;
  subject?: string;
  status?: string;
  details?: string;
  note?: string;
  role?: string;
}): string =>
  [
    'Dear Admin Team,',
    '',
    `I am following up on my support ticket${input.ticketNo ? ` ${input.ticketNo}` : ''} in the ${APP_NAME} app${input.role ? ` (posted as ${input.role})` : ''}.`,
    '',
    input.ticketNo ? `• Ticket: ${input.ticketNo}` : undefined,
    input.subject ? `• Subject: ${input.subject}` : undefined,
    input.status ? `• Status shown in app: ${input.status}` : undefined,
    input.name ? `• My name: ${input.name}` : undefined,
    input.mobile ? `• My mobile: ${input.mobile}` : undefined,
    input.email ? `• My email: ${input.email}` : undefined,
    '',
    input.details ? `What I reported:\n${input.details}` : undefined,
    input.note ? `My additional note:\n${input.note}` : undefined,
    '',
    'Kindly let me know if you need any further details from me. An update would be helpful.',
    '',
    'Thank you,',
    input.name || 'App user',
    input.mobile ? `Mobile: ${input.mobile}` : undefined,
    `${APP_NAME} • ${APP_URL}`,
  ]
    .filter((line): line is string => line !== undefined)
    .join('\n');

/** Marks the thread as a member request so it never reads as an admin memo. */
export const seekerToAdminSubject = (ticketNo?: string): string =>
  `${ticketNo ? `Ticket ${ticketNo}` : 'Support ticket'} — follow-up from member • ${APP_NAME}`;

export const adminFollowupSubject = (input: { topic?: string | null; ticketNo?: string | null }): string =>
  `${APP_NAME}: ${input.topic || 'your request'}${input.ticketNo ? ` (${input.ticketNo})` : ''}`;
