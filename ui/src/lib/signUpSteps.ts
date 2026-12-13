/**
 * The sign-up screens, one question each (owner, 2026-12-13: "full screen step views where the
 * field is not boxes and also auto selected for them to type"). CreateAccountSheet draws them;
 * the order and the typed date of birth live here so they can be tested.
 */

export type SignUpStep =
  | 'email'
  | 'password'
  | 'code'
  | 'name'
  | 'birthday'
  | 'number'
  | 'username'
  | 'displayName'
  | 'goals'
  /** The last screen: doing your Mahi holds you accountable; its button creates the account. */
  | 'accountable';

const EMAIL_STEPS: readonly SignUpStep[] = ['email', 'password', 'code'];
const PROFILE_STEPS: readonly SignUpStep[] = [
  'name',
  'birthday',
  'number',
  'username',
  'displayName',
  'goals',
  'accountable',
];

/** Every screen, in order. Apple and Google accounts are signed in already: no email, password or code. */
export function signUpSteps(social: boolean): SignUpStep[] {
  return social ? [...PROFILE_STEPS] : [...EMAIL_STEPS, ...PROFILE_STEPS];
}

export function stepAfter(steps: readonly SignUpStep[], step: SignUpStep): SignUpStep | null {
  return steps[steps.indexOf(step) + 1] ?? null;
}

export function stepBefore(steps: readonly SignUpStep[], step: SignUpStep): SignUpStep | null {
  const i = steps.indexOf(step);
  return i > 0 ? steps[i - 1]! : null;
}

/** Screens with nothing required: their button says Skip while the field is empty. */
export function optionalStep(step: SignUpStep): boolean {
  return step === 'number' || step === 'displayName';
}

const DOB_DIGITS = 8;

/** The date of birth is typed on the number pad: digits only, day, month, year (DDMMYYYY). */
export function typedDob(text: string): string {
  return text.replace(/\D/g, '').slice(0, DOB_DIGITS);
}

/**
 * The typed digits as DD / MM / YYYY. A separator appears only once the digit after it is typed,
 * so a backspace on the shown text always removes a digit.
 */
export function dobShown(digits: string): string {
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, DOB_DIGITS)];
  return parts.filter(Boolean).join(' / ');
}

/** The saved day, month and year back as typed digits (to show them again on Back). */
export function dobDigits(dob: { dd: string; mm: string; yyyy: string }): string {
  return `${dob.dd}${dob.mm}${dob.yyyy}`;
}

/** Typed digits as the form's day, month and year. */
export function dobFromDigits(digits: string): { dd: string; mm: string; yyyy: string } {
  return { dd: digits.slice(0, 2), mm: digits.slice(2, 4), yyyy: digits.slice(4, DOB_DIGITS) };
}

/**
 * The phone number screen shows "+44" apart, like Bump's (Mahi is UK only, decision #275): what's
 * typed or autofilled ("07762 112900", "+44 7762…", "0044 7762…") is saved as one +44 number, or
 * nothing when the screen was skipped.
 */
export function ukNumber(typed: string): string | null {
  const digits = typed.replace(/\D/g, '').replace(/^(?:00)?44/, '').replace(/^0+/, '');
  return digits ? `+44${digits}` : null;
}

/** The whole date of birth is typed: the screen moves on by itself (the number pad has no return key). */
export function isFullDob(digits: string): boolean {
  return digits.length === DOB_DIGITS;
}

/** What the phone field keeps: the part after +44 (a typed or autofilled +44, 0044 or 0 is dropped). */
export function ukLocal(typed: string): string {
  return typed.replace(/^\s*(?:\+44|0044)\s*/, '').replace(/^0+/, '');
}
