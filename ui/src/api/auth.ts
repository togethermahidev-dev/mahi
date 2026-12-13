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
import { unregisterPushToken } from './push';

const SUPABASE_URL = env.supabaseUrl;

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
 * their password, which signs in again here right before deleting; or, after signing in again
 * with Apple or Google, the account id it must still be (so another account is never deleted).
 */
export type DeletionProof = { password: string } | { userId: string };

export interface DeletionResult {
  error: Error | null;
  /** The password was wrong: nothing was sent or deleted. */
  wrongPassword?: boolean;
  /** The server wants a newer sign-in: nothing was deleted. */
  reauthRequired?: boolean;
}

/** The signed-in account and how it confirms it's them before deleting, or null. */
export async function deletionAccount(): Promise<{ id: string; method: ConfirmMethod } | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, method: confirmMethod(user) } : null;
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
  if (proof && 'password' in proof) {
    if (!me.email) return { error: new Error(NOTHING_DELETED) };
    try {
      const { data: again, error: againError } = await supabase.auth.signInWithPassword({
        email: me.email,
        password: proof.password,
      });
      if (againError) {
        const wrong =
          againError.code === 'invalid_credentials' ||
          /invalid login credentials/i.test(againError.message);
        if (wrong)
          return { error: new Error(DELETE_ACCOUNT_COPY.wrongPassword), wrongPassword: true };
        return { error: new Error(NOTHING_DELETED) };
      }
      if (!again.session || again.session.user.id !== me.id) {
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

/** What the server answers once a code is right: a one-time sign-in token, never emailed. */
export interface SignInToken {
  token_hash: string;
}

/** POST to a code function; its sign-in token, or a throw with the server's own words. */
async function signInTokenFrom(name: string, body: Record<string, unknown>): Promise<SignInToken> {
  const { error, data } = await callFunction(name, body);
  if (error) throw error;
  const hash = data?.token_hash;
  if (typeof hash !== 'string' || hash === '') throw new Error('Couldn’t sign you in. Try again.');
  return { token_hash: hash };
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
export async function completeSignup(
  email: string,
  code: string,
  age: number
): Promise<SignInToken> {
  return signInTokenFrom('complete-signup', {
    email: email.toLowerCase().trim(),
    code,
    age,
    terms_accepted: true,
  });
}

/**
 * Log in: the email and the code sent to it (send-otp, purpose 'login'). The answer is a one-time
 * sign-in token, or one error that never says whether the email has an account.
 */
export async function loginWithCode(email: string, code: string): Promise<SignInToken> {
  return signInTokenFrom('login-with-code', { email: email.toLowerCase().trim(), code });
}

/** How Supabase reads the server's one-time token: an email sign-in. */
const SIGN_IN_TOKEN_TYPE: EmailOtpType = 'email';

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
