// Words and checks for the sign-in and account screens. Pure, so it is unit-tested.

/** Digits in an emailed code. Same as OTP_LENGTH in ./otp (kept apart: that file is not pure). */
export const CODE_LENGTH = 6;

const FUNCTION_FALLBACK = 'Something went wrong. Please try again.';

/** A server function's error answer: its message, or a plain fallback. */
export function functionFailure(body: unknown): { message: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return { message: typeof b.error === 'string' ? b.error : FUNCTION_FALLBACK };
}

/** Where an auth error happened; each has its own plain fallback. */
export type AuthStep = 'login' | 'send-code' | 'check-code' | 'create';

const FALLBACK: Record<AuthStep, string> = {
  login: 'Couldn’t log you in. Try again.',
  'send-code': 'Couldn’t send the code. Try again.',
  'check-code': 'Couldn’t check the code. Try again.',
  create: 'Couldn’t create your account. Try again.',
};

/**
 * What to show for an error from log-in, the code emails or sign-up. Known answers (from
 * Supabase Auth and the send-otp / verify-otp / complete-signup / login-with-code functions) get
 * plain words; anything else gets the step's fallback, never the server's own text.
 */
export function authErrorText(raw: string | null | undefined, step: AuthStep): string {
  const m = raw ?? '';
  if (/network|failed to fetch|no connection|timed? ?out/i.test(m)) {
    return 'Couldn’t reach Mahi. Check your connection and try again.';
  }
  if (/invalid or expired code|code has expired/i.test(m)) {
    return 'That code didn’t work or has run out. Check the latest email, or send a new one.';
  }
  if (/wait a minute/i.test(m)) return 'Wait a minute before asking for another code.';
  if (/too many/i.test(m)) return 'Too many tries. Wait a while, then try again.';
  if (/already has an account|already registered/i.test(m)) {
    return 'That email already has an account. Log in instead.';
  }
  if (/valid email/i.test(m)) return 'Enter a valid email.';
  if (/enter the \d+-digit code/i.test(m)) return `Enter the ${CODE_LENGTH}-digit code.`;
  if (/13 or older/i.test(m)) return UNDER_AGE_MESSAGE;
  return FALLBACK[step];
}

const PERSON_ANSWERS = [
  /invalid or expired code|code has expired/i,
  /wait a minute/i,
  /too many/i,
  /already has an account|already registered/i,
  /valid email/i,
  /enter the \d+-digit code/i,
  /13 or older/i,
];

/**
 * True when an auth error is about what the person typed or how often they asked (a wrong or
 * old code, too many tries): expected, so not reported as a bug. A lost connection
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
