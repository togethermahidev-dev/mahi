'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  cookieOptions,
  revokeSession,
  supabaseAs,
  supabaseWithSession,
} from '@/lib/supabase';
import { parseRole, readCode, safeNext, secondStep } from '@/lib/guard';
import { readStaff } from '@/lib/staff';

export type SignInState = { error: string } | null;
export type EnrolState = { factorId: string; qrCode: string; secret: string } | { error: string } | null;

/** The code step's address, carrying where they were going. */
function codeStepPath(next: string): string {
  const target = safeNext(next);
  return target === '/' ? '/login/code' : `/login/code?next=${encodeURIComponent(target)}`;
}

// Signs in with Supabase Auth on the server, then keeps the session only if the account is on
// staff_users. Anyone else is signed straight back out and never gets a cookie. The password alone
// is not enough for staff pages (aal1): next comes the authenticator-code step.
export async function signIn(_prev: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!email || !password) return { error: 'Enter your email and password.' };

  const { data, error } = await supabaseAs().auth.signInWithPassword({ email, password });
  if (error || !data.session) return { error: "That email and password don't match a Mahi account." };

  const token = data.session.access_token;
  const { data: role, error: roleError } = await supabaseAs(token).rpc('my_staff_role');
  if (roleError || !parseRole(role)) {
    await revokeSession(token);
    return { error: "This account isn't on the staff list." };
  }

  const jar = await cookies();
  jar.set(ACCESS_COOKIE, token, cookieOptions());
  jar.set(REFRESH_COOKIE, data.session.refresh_token, cookieOptions());
  redirect(codeStepPath(String(form.get('next') ?? '')));
}

// The signed-in staff member at the code step, with a client holding their session (the
// supabase.auth.mfa calls need it). Anyone else is sent away.
async function atCodeStep() {
  const { user, role, aal } = await readStaff();
  if (!user) redirect('/login');
  if (!role) redirect('/signout');
  const jar = await cookies();
  const client = await supabaseWithSession(jar.get(ACCESS_COOKIE)?.value ?? '', jar.get(REFRESH_COOKIE)?.value ?? '');
  if (!client) redirect('/login');
  return { client, user, step: secondStep(aal, user.factors) };
}

// First sign-in only: starts setting up an authenticator app and hands back its QR code and key.
// A set-up left half-finished before is removed first, so only one is ever waiting.
export async function startEnrol(_prev: EnrolState, form: FormData): Promise<EnrolState> {
  const next = String(form.get('next') ?? '');
  const { client, user, step } = await atCodeStep();
  if (step.step === 'done') redirect(safeNext(next));
  if (step.step === 'code') redirect(codeStepPath(next));

  for (const f of user.factors ?? []) {
    if (f.factor_type === 'totp' && f.status !== 'verified') await client.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp' });
  if (error || data.type !== 'totp') return { error: "Couldn't start setting up. Try again." };
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

// Checks the 6-digit code. On success the session becomes aal2: new cookies, then the page they
// asked for. While setting up, the code also confirms the new app.
export async function verifyCode(_prev: SignInState, form: FormData): Promise<SignInState> {
  const next = String(form.get('next') ?? '');
  const code = readCode(String(form.get('code') ?? ''));
  if (!code) return { error: 'Enter the 6-digit code from your authenticator app.' };

  const { client, user, step } = await atCodeStep();
  if (step.step === 'done') redirect(safeNext(next));
  // While setting up, the app being set up must be this person's own half-finished one.
  const setUp = String(form.get('factorId') ?? '');
  const factorId =
    step.step === 'code'
      ? step.factorId
      : user.factors?.find((f) => f.id === setUp && f.factor_type === 'totp' && f.status !== 'verified')?.id;
  if (!factorId) return { error: 'That set-up has ended. Reload the page to start again.' };

  const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (error || !data) return { error: "That code didn't work. Codes change every 30 seconds: enter the one showing now." };

  const jar = await cookies();
  jar.set(ACCESS_COOKIE, data.access_token, cookieOptions());
  jar.set(REFRESH_COOKIE, data.refresh_token, cookieOptions());
  redirect(safeNext(next));
}
