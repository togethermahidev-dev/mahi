// Words and checks for the account screens: password reset and account deletion. Pure, so it
// is unit-tested.
import { getPasswordStrength } from './password';

/** Digits in an emailed code. Same as OTP_LENGTH in ./otp (kept apart: that file is not pure). */
export const CODE_LENGTH = 6;

/** Same words as reset-password sends back for a weak password. */
export const WEAK_PASSWORD_MESSAGE =
  'Use 8 or more characters with two of: a capital letter, a number, a symbol.';

/** What stops the new-password step, or null when it can go to the server. */
export function resetFormError(input: { code: string; password: string }): string | null {
  if (!/^\d+$/.test(input.code) || input.code.length !== CODE_LENGTH) {
    return `Enter the ${CODE_LENGTH}-digit code.`;
  }
  const strength = getPasswordStrength(input.password);
  if (strength === null || strength === 'low') return WEAK_PASSWORD_MESSAGE;
  return null;
}

/** Shown after a reset when the automatic log-in didn't work: good news, not an error. */
export const PASSWORD_CHANGED_NOTICE = 'Your password is changed. Log in with your new password.';

/**
 * reset-password changed the password but couldn't sign every other session out (it answers an
 * error with `passwordChanged: true`). The password did change, so never say it didn't. Mahi has
 * no "log out everywhere" setting, so this says only what is true and what to do now.
 */
export const PASSWORD_CHANGED_SIGNED_IN_ELSEWHERE =
  'Your password is changed, but another phone may still be logged in. Log in with your new password.';

/**
 * reset-password logged every phone out (push tokens go with that) but then couldn't change the
 * password (it answers an error with `signedOut: true`). Say exactly that: nothing to log in with
 * yet, so the next step is a new code.
 */
export const PASSWORD_NOT_CHANGED_SIGNED_OUT =
  'Your password was not changed, but every phone logged in to your account was logged out. Ask for a new code and try again.';

const FUNCTION_FALLBACK = 'Something went wrong. Please try again.';

/**
 * A server function's error answer: its message, whether the password changed anyway, and
 * whether every phone was logged out anyway.
 */
export function functionFailure(body: unknown): {
  message: string;
  passwordChanged: boolean;
  signedOut: boolean;
} {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    message: typeof b.error === 'string' ? b.error : FUNCTION_FALLBACK,
    passwordChanged: b.passwordChanged === true,
    signedOut: b.signedOut === true,
  };
}

/** Where an auth error happened; each has its own plain fallback. */
export type AuthStep = 'login' | 'send-code' | 'check-code' | 'reset' | 'create';

const FALLBACK: Record<AuthStep, string> = {
  login: 'Couldn’t log you in. Try again.',
  'send-code': 'Couldn’t send the code. Try again.',
  'check-code': 'Couldn’t check the code. Try again.',
  reset: 'Couldn’t change your password. Try again.',
  create: 'Couldn’t create your account. Try again.',
};

/**
 * What to show for an error from log-in, the code emails, reset or sign-up. Known answers (from
 * Supabase Auth and the send-otp / verify-otp / complete-signup / send-reset-code /
 * reset-password functions) get plain words; anything else gets the step's fallback, never the
 * server's own text.
 */
export function authErrorText(
  raw: string | null | undefined,
  step: AuthStep,
  opts: { canReset?: boolean; passwordChanged?: boolean; signedOut?: boolean } = {}
): string {
  if (opts.passwordChanged) return PASSWORD_CHANGED_SIGNED_IN_ELSEWHERE;
  if (opts.signedOut) return PASSWORD_NOT_CHANGED_SIGNED_OUT;
  const m = raw ?? '';
  if (/network|failed to fetch|no connection|timed? ?out/i.test(m)) {
    return 'Couldn’t reach Mahi. Check your connection and try again.';
  }
  if (/invalid login credentials/i.test(m)) {
    return opts.canReset
      ? 'That email and password don’t match. Check them, or reset your password.'
      : 'That email and password don’t match. Check them and try again.';
  }
  if (/invalid or expired code|code has expired/i.test(m)) {
    return 'That code didn’t work or has run out. Check the latest email, or send a new one.';
  }
  if (/wait a minute/i.test(m)) return 'Wait a minute before asking for another code.';
  if (/too many/i.test(m)) return 'Too many tries. Wait a while, then try again.';
  if (/already has an account|already registered/i.test(m)) {
    return 'That email already has an account. Log in instead.';
  }
  if (/two of: a capital letter/i.test(m)) return WEAK_PASSWORD_MESSAGE;
  if (/valid email/i.test(m)) return 'Enter a valid email.';
  if (/enter the \d+-digit code/i.test(m)) return `Enter the ${CODE_LENGTH}-digit code.`;
  if (/13 or older/i.test(m)) return UNDER_AGE_MESSAGE;
  if (/valid date of birth/i.test(m)) return DOB_MESSAGE;
  if (/enter your date of birth/i.test(m)) return DOB_REQUIRED_MESSAGE;
  return FALLBACK[step];
}

const PERSON_ANSWERS = [
  /invalid login credentials/i,
  /invalid or expired code|code has expired/i,
  /wait a minute/i,
  /too many/i,
  /already has an account|already registered/i,
  /two of: a capital letter/i,
  /valid email/i,
  /enter the \d+-digit code/i,
  /13 or older/i,
  /valid date of birth/i,
  /enter your date of birth/i,
];

/**
 * True when an auth error is about what the person typed or how often they asked (wrong
 * password, old code, too many tries): expected, so not reported as a bug. A lost connection
 * and anything unknown are false.
 */
export function isPersonAuthAnswer(raw: string | null | undefined): boolean {
  const m = raw ?? '';
  return PERSON_ANSWERS.some((re) => re.test(m));
}

/** The username rule, the same one the server keeps (20261015130000_small_fixes). */
export const USERNAME_RULE = 'Use 3 to 30 letters, numbers, dots or underscores.';

/** What's wrong with a username as typed, or null (empty is said separately, as "required"). */
export function usernameProblem(input: string): string | null {
  const name = input.trim().toLowerCase();
  if (!name) return null;
  return /^[a-z0-9._]{3,30}$/.test(name) ? null : USERNAME_RULE;
}

/** A display name that says "Mahi" on its own is kept for Mahi itself (the server refuses it). */
export function displayNameProblem(input: string): string | null {
  return /(^|[^\p{L}\p{N}])mahi($|[^\p{L}\p{N}])/iu.test(input.trim())
    ? 'That name is kept for Mahi itself.'
    : null;
}

/** Mahi is for people 13 and over; complete-signup keeps the same rule (signupAgeProblem). */
export const MIN_AGE = 13;
export const UNDER_AGE_MESSAGE = 'You need to be 13 or older to use Mahi.';
const DOB_MESSAGE = 'Enter a valid date of birth.';
/** complete-signup's answer (date_of_birth_required) when no date of birth was sent. */
const DOB_REQUIRED_MESSAGE = 'Enter your date of birth.';

type DateOfBirth = { dd: string; mm: string; yyyy: string };

/** The date of birth as the server reads it: YYYY-MM-DD. */
export function dateOfBirthIso({ dd, mm, yyyy }: DateOfBirth): string {
  return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
}

/**
 * What's wrong with a date of birth at sign-up, or null: missing, not a real day or in the future
 * asks for a real date; under 13 (on the phone's own calendar) is refused.
 */
export function dateOfBirthProblem(dob: DateOfBirth, today: Date = new Date()): string | null {
  const [d, m, y] = [Number(dob.dd), Number(dob.mm), Number(dob.yyyy)];
  if (!dob.dd || !dob.mm || dob.yyyy.length !== 4 || !d || !m || !y) return DOB_MESSAGE;
  const born = new Date(y, m - 1, d);
  if (born.getFullYear() !== y || born.getMonth() !== m - 1 || born.getDate() !== d) {
    return DOB_MESSAGE;
  }
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (born > day) return DOB_MESSAGE;
  return new Date(y + MIN_AGE, m - 1, d) > day ? UNDER_AGE_MESSAGE : null;
}
