/**
 * The job-role picker used by both vacancy forms.
 *
 * `vacancies.type` is plain free text (the only `check (role in …)` constraints in the
 * schema are account roles, seeker/recruiter), so "Others" needs no migration. Job
 * Seekers have always typed any role they wanted into "Required role / designation",
 * so the posting side was the only half limited to a fixed list.
 */
export const JOB_ROLES = [
  'Trainee MR',
  'Field MR',
  'Senior MR',
  'ASM',
  'RSM',
  'ZSM',
  'NSM',
] as const;

export const OTHER_ROLE = 'Others';

/** Options for the picker: the standard list, then Others, which stays last. */
export const roleOptionsFor = (current: string): string[] => {
  const known = (JOB_ROLES as readonly string[]).includes(current) || current === OTHER_ROLE || !current;
  return known ? [...JOB_ROLES, OTHER_ROLE] : [current, OTHER_ROLE];
};

/**
 * What actually gets stored. Choosing Others and naming the role keeps the real title
 * searchable ("District Manager" matches recruiter filters), while leaving the box
 * empty still records a valid "Others".
 */
export const resolveRole = (selected: string, otherText: string): string => {
  if (selected !== OTHER_ROLE) return selected;
  const custom = otherText.trim().replace(/\s+/g, ' ').slice(0, 40);
  return custom || OTHER_ROLE;
};
