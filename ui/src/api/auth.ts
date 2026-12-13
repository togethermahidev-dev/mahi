/**
 * Auth API
 *
 * Currently backed by Supabase Auth + the `complete-signup` and `login-with-code` Edge Functions.
 * There is no password (owner, 2026-12-13): the emailed code is the way in, for sign-up and for
 * log-in. Each answers with a one-time sign-in token that `signInWithToken` trades for the session.
 */

import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { env } from '@/lib/env';
import { reportError } from '@/lib/sentry';
import {
  confirmMethod,
  DELETE_ACCOUNT_COPY,
  type ConfirmMethod,
  type DeletionAnswer,
} from '@/lib/accountDeletion';
import { functionFailure } from '@/lib/account';
import { requestIdFor, sendOTP, type OtpPurpose } from '@/lib/otp';
import { unregisterPushToken } from './push';

const SUPABASE_URL = env.supabaseUrl;

/** How Supabase reads the server's one-time sign-in token: an email sign-in. */
const SIGN_IN_TOKEN_TYPE: EmailOtpType = 'email';

export async function signOut() {
  // Must run while still signed in; a failure must not block signing out.
  await unregisterPushToken()
    .then(({ error }) => {
      if (error) reportError(error, { flow: 'push', action: 'unregister', level: 'warning' });
    })
    .catch((err) => reportError(err, { flow: 'push', action: 'unregister', level: 'warning' }));
  return supabase.auth.signOut();
}

/**
 * POST to an Edge Function; `{ error }` carries the server's own message when it refuses, `data`
 * the reply on success.
 */
async function callFunction(
  name: string,
  body: Record<string, unknown>,
  accessToken?: string
): Promise<{
  error: Error | null;
  data?: Record<string, unknown>;
  /** The server's own code for a refusal (e.g. "reauth_required"). */
  code?: string;
  /** The answer's HTTP status, when the server refused. */
  status?: number;
}> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.supabaseAnonKey,
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { error: null, data };
    }
    const answer: unknown = await res.json().catch(() => ({}));
    const code = (answer as { code?: unknown } | null)?.code;
    return {
      error: new Error(functionFailure(answer).message),
      status: res.status,
      ...(typeof code === 'string' ? { code } : {}),
    };
  } catch {
    return { error: new Error('No connection. Check your internet and try again.') };
  }
}

/**
 * Delete the signed-in account for good (the account first, every row cascading; then its photos,
 * Apple's access for an Apple account, and its analytics), then sign out on this phone only — the
 * server session is already gone. App.tsx's onAuthStateChange resets every store and shows the
 * welcome screen. A failed Apple revoke or analytics erase never stops the deletion; each is
 * reported as a warning.
 *
 * `why` (the reason sheet): left with the account first (`set_account_deletion_reason`), so the
 * server keeps it, with nothing that says who, as the account goes. A reason that can't be left
 * never stops the deletion either; it is reported as a warning and the account goes without one.
 */
/**
 * Proof it's the person (S-044; the server deletes only with a sign-in from the last 5 minutes):
 * the code emailed to their address (send-otp, for log-in), which signs in again here right before
 * deleting; or, after signing in again with Apple or Google, the account id it must still be (so
 * another account is never deleted).
 */
export type DeletionProof = { code: string; requestId?: string | null } | { userId: string };

export interface DeletionResult {
  error: Error | null;
  /** The code was wrong or old: nothing was sent or deleted. */
  wrongCode?: boolean;
  /** The server wants a newer sign-in: nothing was deleted. */
  reauthRequired?: boolean;
}

/** The signed-in account, its email and how it confirms it's them before deleting, or null. */
export async function deletionAccount(): Promise<{
  id: string;
  email: string | null;
  method: ConfirmMethod;
} | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? null, method: confirmMethod(user) } : null;
}

const NOTHING_DELETED = 'Couldn’t confirm it’s you. Nothing was deleted. Please try again.';

export async function deleteAccount(
  why?: DeletionAnswer,
  proof?: DeletionProof
): Promise<DeletionResult> {
  const { data } = await supabase.auth.getSession();
  let token = data.session?.access_token;
  const me = data.session?.user;
  if (!token || !me) return { error: new Error('Log in again, then try again.') };
  if (proof && 'code' in proof) {
    if (!me.email) return { error: new Error(NOTHING_DELETED) };
    // The emailed code signs in again: login-with-code's one-time token, traded for a session.
    const {
      error: codeError,
      data: answer,
      status: codeStatus,
    } = await callFunction('login-with-code', {
      email: me.email.toLowerCase().trim(),
      code: proof.code,
      ...withRequestId(proof.requestId ?? requestIdFor(me.email.toLowerCase().trim(), 'login')),
    });
    if (codeError) {
      if (codeStatus === 429) {
        // The person's to wait out, in the sheet, like a wrong code.
        return { error: new Error(`${TOO_MANY_TRIES} Nothing was deleted.`), wrongCode: true };
      }
      if (/no connection/i.test(codeError.message)) {
        return {
          error: new Error(
            'No connection. Nothing was deleted. Check your internet and try again.'
          ),
        };
      }
      return { error: new Error(DELETE_ACCOUNT_COPY.wrongCode), wrongCode: true };
    }
    const hash = answer?.token_hash;
    if (typeof hash !== 'string' || hash === '') return { error: new Error(NOTHING_DELETED) };
    try {
      const { data: again, error: againError } = await supabase.auth.verifyOtp({
        token_hash: hash,
        type: SIGN_IN_TOKEN_TYPE,
      });
      if (againError || !again.session || again.session.user.id !== me.id) {
        return { error: new Error(NOTHING_DELETED) };
      }
      token = again.session.access_token;
    } catch {
      return {
        error: new Error('No connection. Nothing was deleted. Check your internet and try again.'),
      };
    }
  } else if (proof && me.id !== proof.userId) {
    return { error: new Error('That’s a different account. Nothing was deleted.') };
  }
  if (why) {
    // Sentry knows the account, so the report says only that the call failed, never the reason.
    const report = (err: unknown) =>
      reportError(err, {
        flow: 'account',
        action: 'setDeletionReason',
        level: 'warning',
        extra: { rpc: 'set_account_deletion_reason' },
      });
    try {
      const { error: whyError } = await supabase.rpc(
        'set_account_deletion_reason' as never,
        { p_reason: why.reason, p_note: why.note } as never
      );
      if (whyError) report(whyError);
    } catch (err) {
      report(err);
    }
  }
  const { error, data: reply, code } = await callFunction('delete-account', {}, token);
  if (error) return code === 'reauth_required' ? { error, reauthRequired: true } : { error };
  const apple = reply?.apple;
  if (apple === 'failed' || apple === 'not_configured') {
    reportError(new Error(`Apple revoke on account deletion: ${apple}`), {
      flow: 'account',
      action: 'appleRevoke',
      level: 'warning',
    });
  }
  // The server couldn't erase the person's analytics (no key set, or PostHog refused): its log
  // has the details for staff; this makes it visible beside the other account warnings.
  const analytics = reply?.analytics;
  if (analytics === 'failed' || analytics === 'not_configured') {
    reportError(new Error(`Analytics erase on account deletion: ${analytics}`), {
      flow: 'account',
      action: 'analyticsErase',
      level: 'warning',
    });
  }
  await supabase.auth.signOut({ scope: 'local' });
  return { error: null };
}

/**
 * After Sign in with Apple: hand Apple's one-time authorization code to the server, which keeps
 * Apple's refresh token so deleting the account can revoke Apple's access (App Store guideline
 * 5.1.1(v)). Never throws and never blocks sign-in: a failure is reported as a warning.
 */
export async function saveAppleToken(code: string | null | undefined): Promise<void> {
  if (!code) return;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const { error } = await callFunction('apple-token', { code }, token);
    if (error) reportError(error, { flow: 'auth', action: 'appleSaveToken', level: 'warning' });
  } catch (err) {
    reportError(err, { flow: 'auth', action: 'appleSaveToken', level: 'warning' });
  }
}

/**
 * What the server answers once a code is right: a one-time sign-in token, never emailed.
 * `tokenHash` and `token_hash` are the same value (the second for screens written before).
 */
export interface SignInToken {
  tokenHash: string;
  token_hash: string;
}

/** The request id field for a code function's body, when there is one. */
function withRequestId(id: string | null | undefined): { request_id?: string } {
  return id ? { request_id: id } : {};
}

/**
 * Ask for an emailed code (send-otp): resolves the request id the server made for it, which
 * checking the code needs (review 2026-12-13); throws with the server's words when refused.
 */
export async function sendCode(
  email: string,
  purpose: OtpPurpose
): Promise<{ requestId: string | null }> {
  return sendOTP(email, purpose);
}

/** The limits' answer (429), in the words the app shows for it. */
const TOO_MANY_TRIES = 'Too many tries. Wait a while, then try again.';

/** complete-signup made the account but couldn't sign it in: log in with a code to carry on. */
const LOG_IN_NEEDED = 'log_in_needed';

/** A code function's refusal: its words, and the server's own code when it sent one. */
export type SignInRefusal = Error & { code?: string };

/** The account is made but not signed in (complete-signup's "log_in_needed"). */
export function isLogInNeeded(e: unknown): boolean {
  return e instanceof Error && (e as SignInRefusal).code === LOG_IN_NEEDED;
}

/**
 * POST to a code function; its sign-in token, or a throw with the server's own words (a 409 says
 * the email already has an account, a 429 says too many tries) and its code.
 */
async function signInTokenFrom(name: string, body: Record<string, unknown>): Promise<SignInToken> {
  const { error, data, code, status } = await callFunction(name, body);
  if (error) {
    const message =
      status === 429
        ? TOO_MANY_TRIES
        : status === 409 && !code
          ? 'This email already has an account. Log in instead.'
          : error.message;
    // A 409 with no code of its own is an email that already has an account.
    const refusal = code ?? (status === 409 ? EMAIL_EXISTS : undefined);
    throw Object.assign(new Error(message, { cause: error }), refusal ? { code: refusal } : {});
  }
  const hash = data?.token_hash;
  if (typeof hash !== 'string' || hash === '') throw new Error('Couldn’t sign you in. Try again.');
  return { tokenHash: hash, token_hash: hash };
}

/** complete-signup's refusal for an email that already has an account: offer to log in. */
const EMAIL_EXISTS = 'email_exists';

/**
 * The codes a sign-up refusal can carry: 'username_taken' (pick another username),
 * 'invalid_username', 'email_exists' (offer to log in instead), 'log_in_needed' (the account is
 * made; log in to carry on), and the age codes.
 */
export type SignUpRefusalCode =
  | 'username_taken'
  | 'invalid_username'
  | 'email_exists'
  | 'log_in_needed'
  | 'age_required'
  | 'under_13'
  | 'invalid_age';

/** Everything complete-signup needs, the profile included (made in the same call). */
export interface CompleteSignupInput {
  email: string;
  code: string;
  /** From sendCode; when missing, the last request id sent to this email. */
  requestId?: string | null;
  age: number;
  termsAccepted: boolean;
  profile: { username: string; firstName: string; lastName: string };
}

/**
 * Complete signup: the email's code (already checked by verify-otp), the age and the terms. The
 * server checks the code again, refuses anyone under 13, and creates the account with its email
 * confirmed and no password. It answers with a one-time sign-in token: trade it for the session
 * with `signInWithToken`.
 *
 * Body: { email, code, age, terms_accepted }
 * - email: lower-cased and trimmed
 * - code: the 6-digit code sent to the email (send-otp, purpose 'signup')
 * - age: whole years, as typed; nothing else about it is kept
 * - terms_accepted: the person continued past the Terms line
 */
export async function completeSignup(input: CompleteSignupInput): Promise<SignInToken>;
/** The earlier form (no profile): kept so screens written before still work. */
export async function completeSignup(email: string, code: string, age: number): Promise<SignInToken>;
export async function completeSignup(
  input: CompleteSignupInput | string,
  code?: string,
  age?: number
): Promise<SignInToken> {
  if (typeof input === 'string') {
    const email = input.toLowerCase().trim();
    return signInTokenFrom('complete-signup', {
      email,
      code,
      ...withRequestId(requestIdFor(email, 'signup')),
      age,
      terms_accepted: true,
    });
  }
  const email = input.email.toLowerCase().trim();
  return signInTokenFrom('complete-signup', {
    email,
    code: input.code,
    ...withRequestId(input.requestId ?? requestIdFor(email, 'signup')),
    age: input.age,
    terms_accepted: input.termsAccepted,
    profile: {
      username: input.profile.username,
      first_name: input.profile.firstName,
      last_name: input.profile.lastName,
    },
  });
}

/**
 * Log in: the email and the code sent to it (send-otp, purpose 'login'). The answer is a one-time
 * sign-in token, or one error that never says whether the email has an account.
 */
export async function logInWithCode(input: {
  email: string;
  code: string;
  requestId?: string | null;
}): Promise<SignInToken> {
  const email = input.email.toLowerCase().trim();
  return signInTokenFrom('login-with-code', {
    email,
    code: input.code,
    ...withRequestId(input.requestId ?? requestIdFor(email, 'login')),
  });
}

/** The earlier form: the last request id sent to this email is used. */
export async function loginWithCode(email: string, code: string): Promise<SignInToken> {
  return logInWithCode({ email, code });
}

/**
 * Trades the one-time token for the session (stored as every session is). App.tsx's
 * onAuthStateChange then moves the app on. Throws when the token is refused.
 */
export async function signInWithToken(tokenHash: string): Promise<{ userId: string }> {
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: SIGN_IN_TOKEN_TYPE,
  });
  if (error || !data.session) throw new Error(error?.message ?? 'Couldn’t sign you in. Try again.');
  return { userId: data.session.user.id };
}
