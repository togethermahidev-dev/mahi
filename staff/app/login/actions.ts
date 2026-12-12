'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  cookieOptions,
  revokeSession,
  supabaseAs,
  supabaseWithSession,
} from '@/lib/supabase';
import { parseRole, readCode, safeNext, secondStep, setUpRefusal } from '@/lib/guard';
import { addressLimiter, clientAddress, codeLimiter, emailLimiter, loginKeys, signInRefusal } from '@/lib/loginLimit';
import { SEEN_COOKIE } from '@/lib/idle';
import { readStaff } from '@/lib/staff';

export type SignInState = { error: string } | null;
export type EnrolState = { factorId: string; qrCode: string; secret: string } | { error: string } | null;

/** The code step's address, carrying where they were going. */
function codeStepPath(next: string): string {
  const target = safeNext(next);
  return target === '/' ? '/login/code' : `/login/code?next=${encodeURIComponent(target)}`;
}

/** Keeps the new session: both tokens, and the time for the idle sign-out (lib/idle.ts). */
async function keepSession(access: string, refresh: string) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, access, cookieOptions());
  jar.set(REFRESH_COOKIE, refresh, cookieOptions());
  jar.set(SEEN_COOKIE, String(Date.now()), cookieOptions());
}

// Signs in with Supabase Auth on the server, then keeps the session only if the account is on
// staff_users. Anyone else is signed straight back out and never gets a cookie, and reads the
// same words as a wrong password, so a stranger can't tell which emails are staff. Tries are
// limited per email and per address before Auth is asked. The password alone is not enough for
// staff pages (aal1): next comes the authenticator-code step.
export async function signIn(_prev: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!email || !password) return { error: 'Enter your email and password.' };

  const [emailKey, addressKey] = loginKeys(email, clientAddress(await headers()));
  if (!emailLimiter.hit(emailKey) || !addressLimiter.hit(addressKey)) return { error: signInRefusal('limited') };

  const { data, error } = await supabaseAs().auth.signInWithPassword({ email, password });
  if (error || !data.session) return { error: signInRefusal('wrong') };

  const token = data.session.access_token;
  const { data: role, error: roleError } = await supabaseAs(token).rpc('my_staff_role');
  if (roleError || !parseRole(role)) {
    await revokeSession(token, data.session.refresh_token);
    return { error: signInRefusal('not_staff') };
  }

  await keepSession(token, data.session.refresh_token);
  redirect(codeStepPath(String(form.get('next') ?? '')));
}

// The signed-in staff member at the code step, with a client holding their session (the
// supabase.auth.mfa calls need it). Anyone else is sent away.
async function atCodeStep() {
  const { user, role, aal, approvedId } = await readStaff();
  if (!user) redirect('/login');
  if (!role) redirect('/signout');
  const jar = await cookies();
  const client = await supabaseWithSession(jar.get(ACCESS_COOKIE)?.value ?? '', jar.get(REFRESH_COOKIE)?.value ?? '');
  if (!client) redirect('/login');
  return { client, user, step: secondStep(aal, user.factors, approvedId) };
}

// First sign-in only: starts setting up an authenticator app and hands back its QR code and key.
// A set-up left half-finished before is removed first, so only one is ever waiting.
export async function startEnrol(_prev: EnrolState, form: FormData): Promise<EnrolState> {
  const next = String(form.get('next') ?? '');
  const { client, user, step } = await atCodeStep();
  if (step.step !== 'enrol') redirect(codeStepPath(next));

  for (const f of user.factors ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified') await client.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp' });
  if (error || data.type !== 'totp') return { error: "Couldn't start setting up. Try again." };
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

// Checks the 6-digit code. On success the session becomes aal2: new cookies, then the page they
// asked for. While setting up, the code also confirms the new app, and the owner's one-time set-up
// code must approve it (staff_approve_factor): anyone who only knows a staff password can't set
// up their own app. Ten codes per person every 15 minutes.
export async function verifyCode(_prev: SignInState, form: FormData): Promise<SignInState> {
  const next = String(form.get('next') ?? '');
  const code = readCode(String(form.get('code') ?? ''));
  if (!code) return { error: 'Enter the 6-digit code from your authenticator app.' };

  const { client, user, step } = await atCodeStep();
  if (step.step === 'done') redirect(safeNext(next));
  if (step.step === 'blocked') redirect(codeStepPath(next));
  // While setting up, the app being set up must be this person's own half-finished one.
  const setUp = String(form.get('factorId') ?? '');
  const factorId =
    step.step === 'code'
      ? step.factorId
      : user.factors?.find((f) => f.id === setUp && f.factor_type === 'totp' && f.status !== 'verified')?.id;
  if (!factorId) return { error: 'That set-up has ended. Reload the page to start again.' };
  const setupCode = String(form.get('setupCode') ?? '').trim();
  if (step.step === 'enrol' && !setupCode) return { error: 'Enter the set-up code the owner gave you.' };
  if (!codeLimiter.hit(`code:${user.id}`)) return { error: signInRefusal('limited') };

  const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (error || !data) return { error: "That code didn't work. Codes change every 30 seconds: enter the one showing now." };

  // Setting up: unless the database approves the new app with the set-up code, it is removed
  // again and nothing is let in.
  if (step.step === 'enrol') {
    const { data: approved, error: approveError } = await supabaseAs(data.access_token).rpc('staff_approve_factor', {
      p_setup_code: setupCode,
      p_factor_id: factorId,
    });
    const refusal = setUpRefusal(approved, approveError);
    if (refusal) {
      const fresh = await supabaseWithSession(data.access_token, data.refresh_token);
      await fresh?.auth.mfa.unenroll({ factorId });
      await revokeSession(data.access_token, data.refresh_token);
      return { error: refusal };
    }
  }

  await keepSession(data.access_token, data.refresh_token);
  redirect(safeNext(next));
}
