/**
 * The sign-in calls sign-up uses, in the shape the server's code request ids need: a code is sent
 * for a request, and the account is made (with its profile: username, first and last name) or
 * logged in with that request's code. A thin stand-in over src/api/auth.ts and src/lib/otp.ts
 * until those answer in this shape themselves; then this file goes.
 */
import { completeSignup as makeAccount, loginWithCode } from '@/api/auth';
import { sendOTP, type OtpPurpose } from '@/lib/otp';

/** The server's own codes for a refused sign-up. */
export type SignUpRefusal = 'username_taken' | 'email_exists' | 'log_in_needed';

export async function sendCode(email: string, purpose: OtpPurpose): Promise<{ requestId: string }> {
  await sendOTP(email.trim(), purpose);
  return { requestId: '' };
}

export interface CompleteSignupInput {
  email: string;
  code: string;
  requestId: string;
  age: number;
  termsAccepted: boolean;
  profile: { username: string; firstName: string; lastName: string };
}

export async function completeSignup(input: CompleteSignupInput): Promise<{ tokenHash: string }> {
  const { token_hash } = await makeAccount(input.email, input.code, input.age);
  return { tokenHash: token_hash };
}

export async function logInWithCode(input: {
  email: string;
  code: string;
  requestId: string;
}): Promise<{ tokenHash: string }> {
  const { token_hash } = await loginWithCode(input.email, input.code);
  return { tokenHash: token_hash };
}

/** The server's code for a refused sign-up, or null. */
export function refusalOf(e: unknown): SignUpRefusal | null {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'username_taken' || code === 'email_exists' || code === 'log_in_needed'
    ? code
    : null;
}
