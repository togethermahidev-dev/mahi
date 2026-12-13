/**
 * The sign-in calls sign-up uses: a code is sent for a request, and the account is made (with its
 * profile: username, first and last name) or logged in with that request's code. Thin wrappers
 * over src/api/auth.ts, in the shape sign-up's screens use.
 */
import {
  completeSignup as makeAccount,
  logInWithCode as logIn,
  sendCode as askForCode,
  type CompleteSignupInput,
} from '@/api/auth';
import type { OtpPurpose } from '@/lib/otp';

export type { CompleteSignupInput };

/** The server's own codes for a refused sign-up. */
export type SignUpRefusal = 'username_taken' | 'email_exists' | 'log_in_needed';

export async function sendCode(email: string, purpose: OtpPurpose): Promise<{ requestId: string }> {
  const { requestId } = await askForCode(email.trim(), purpose);
  return { requestId: requestId ?? '' };
}

export async function completeSignup(input: CompleteSignupInput): Promise<{ tokenHash: string }> {
  const { tokenHash } = await makeAccount({ ...input, requestId: input.requestId || null });
  return { tokenHash };
}

export async function logInWithCode(input: {
  email: string;
  code: string;
  requestId: string;
}): Promise<{ tokenHash: string }> {
  const { tokenHash } = await logIn({ ...input, requestId: input.requestId || null });
  return { tokenHash };
}

/** The server's code for a refused sign-up, or null. */
export function refusalOf(e: unknown): SignUpRefusal | null {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'username_taken' || code === 'email_exists' || code === 'log_in_needed'
    ? code
    : null;
}
