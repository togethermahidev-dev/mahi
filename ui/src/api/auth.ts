/**
 * Auth API
 *
 * Currently backed by Supabase Auth + the `complete-signup` Edge Function.
 * When the Next.js backend is ready, swap each function body to call your
 * Next.js API routes (e.g. POST /api/auth/login) and remove the Supabase
 * imports — screens and components stay untouched.
 */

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

export async function signIn(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}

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
  body: Record<string, string>,
  accessToken?: string
): Promise<{
  error: Error | null;
  data?: Record<string, unknown>;
  passwordChanged?: boolean;
  signedOut?: boolean;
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
    const failure = functionFailure(answer);
    const code = (answer as { code?: unknown } | null)?.code;
    return {
      error: new Error(failure.message),
      passwordChanged: failure.passwordChanged,
      signedOut: failure.signedOut,
      ...(typeof code === 'string' ? { code } : {}),
    };
  } catch {
    return { error: new Error('No connection. Check your internet and try again.') };
  }
}

/**
 * Password reset, step 1: email a 6-digit code. The server answers the same whether or not the
 * email has an account.
 */
export async function sendResetCode(email: string) {
  return callFunction('send-reset-code', { email: email.toLowerCase().trim() });
}

/**
 * Password reset, step 2: the code and the new password. On success the password is changed;
 * log in with it next.
 */
export async function resetPassword(email: string, code: string, password: string) {
  return callFunction('reset-password', { email: email.toLowerCase().trim(), code, password });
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

/**
 * Complete signup: verify the OTP and create a confirmed auth user.
 *
 * Body: { email, password, code, date_of_birth, terms_accepted }
 * - email: user's email
 * - password: user's password (8+ chars)
 * - code: OTP sent to the email
 * - date_of_birth: YYYY-MM-DD; the server refuses anyone under 13 and doesn't keep it (the
 *   profile insert saves it, privately)
 * - terms_accepted: the person continued past the Terms line at step 1
 *
 * The Edge Function verifies the code server-side before creating the auth
 * user with email_confirm: true, then deletes the OTP record. This makes OTP
 * verification mandatory and server-authoritative.
 */
export async function completeSignup(
  email: string,
  password: string,
  code: string,
  dateOfBirth: string
) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/complete-signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      code,
      date_of_birth: dateOfBirth,
      terms_accepted: true,
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? 'Signup failed');
  }

  return response.json();
}
