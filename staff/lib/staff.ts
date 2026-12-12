// The server-side staff check every portal page and action runs first.
// Signed in + on staff_users + the authenticator code given (aal2), from the app the owner's
// set-up code approved → allowed.
// Staff who have only given their password (aal1), or whose app isn't approved → the code step
// (/login/code).
// Signed in but not staff → signed out (/signout). Not signed in → the sign-in page.

import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { ACCESS_COOKIE, supabaseAs } from './supabase';
import { accessFor, appApproved, parseRole, tokenAal, type StaffRole } from './guard';

export type Staff = { db: SupabaseClient; user: User; role: StaffRole };

type Session = {
  db: SupabaseClient;
  user: User | null;
  role: StaffRole | null;
  aal: string | null;
  /** staff_users.approved_factor_id; undefined when it couldn't be read. */
  approvedId?: string | null;
};

/** Who the cookies belong to, checked with Supabase Auth: their account, staff role, aal and approved app. */
export const readStaff = cache(async (): Promise<Session> => {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const db = supabaseAs(token);
  if (!token) return { db, user: null, role: null, aal: null };
  // getUser checks the token with Supabase Auth; a forged or revoked cookie fails here, so the
  // aal read from it afterwards can be trusted.
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return { db, user: null, role: null, aal: null };
  const [{ data: role }, own] = await Promise.all([
    db.rpc('my_staff_role'),
    db.from('staff_users').select('approved_factor_id').eq('user_id', data.user.id).maybeSingle(),
  ]);
  const approvedId = own.error ? undefined : ((own.data?.approved_factor_id as string | null | undefined) ?? null);
  return { db, user: data.user, role: parseRole(role), aal: tokenAal(token), approvedId };
});

export async function requireStaff(): Promise<Staff> {
  const { db, user, role, aal, approvedId } = await readStaff();
  const access = accessFor({
    signedIn: !!user,
    role,
    aal,
    appApproved: approvedId === undefined || appApproved(user?.factors, approvedId),
  });
  if (access === 'sign-in') redirect('/login');
  if (access === 'sign-out') redirect('/signout');
  if (access === 'second-step') redirect('/login/code');
  return { db, user: user as User, role: role as StaffRole };
}
