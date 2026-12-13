/**
 * The sign-up screens, one question each, like Bump's (owner, 2026-12-13: name, username, age,
 * email, then the emailed code; no password). The account is made at the code. CreateAccountSheet
 * draws them; the order and the typed answers' rules live here so they can be tested.
 *
 * The display name, the optional phone number and the goals stay in sign-up for now: nothing in
 * the profile or Settings can set them later, and contact matching ("You might know them") finds
 * people by their number. They go once the profile can set them.
 */
import { MIN_AGE, UNDER_AGE_MESSAGE } from './account';

export type SignUpStep =
  | 'name'
  | 'username'
  | 'displayName'
  | 'age'
  | 'number'
  | 'goals'
  | 'email'
  /** The emailed code: the right one makes the account. */
  | 'code';

const PROFILE_STEPS: readonly SignUpStep[] = [
  'name',
  'username',
  'displayName',
  'age',
  'number',
  'goals',
];
const EMAIL_STEPS: readonly SignUpStep[] = ['email', 'code'];

/** Every screen, in order. Apple and Google accounts are signed in already: no email or code. */
export function signUpSteps(social: boolean): SignUpStep[] {
  return social ? [...PROFILE_STEPS] : [...PROFILE_STEPS, ...EMAIL_STEPS];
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

/** The keyboard each screen opens (like Bump's, it stays up and changes type); none for goals. */
export type StepKeyboard = 'letters' | 'number' | 'phone' | 'email' | 'code' | 'none';

const KEYBOARDS: Record<SignUpStep, StepKeyboard> = {
  name: 'letters',
  username: 'letters',
  displayName: 'letters',
  age: 'number',
  number: 'phone',
  goals: 'none',
  email: 'email',
  code: 'code',
};

export function stepKeyboard(step: SignUpStep): StepKeyboard {
  return KEYBOARDS[step];
}

const AGE_DIGITS = 2;

/** The age is typed on the number pad: digits only, at most two. */
export function typedAge(text: string): string {
  return text.replace(/\D/g, '').slice(0, AGE_DIGITS);
}

/** Both digits are in: the screen moves on by itself (the number pad has no return key). */
export function isFullAge(digits: string): boolean {
  return digits.length === AGE_DIGITS;
}

/** What's wrong with the typed age, or null. complete-signup refuses under 13 too. */
export function ageProblem(digits: string): string | null {
  if (!digits) return 'Enter your age.';
  return Number(digits) < MIN_AGE ? UNDER_AGE_MESSAGE : null;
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

/** What the phone field keeps: the part after +44 (a typed or autofilled +44, 0044 or 0 is dropped). */
export function ukLocal(typed: string): string {
  return typed.replace(/^\s*(?:\+44|0044)\s*/, '').replace(/^0+/, '');
}
