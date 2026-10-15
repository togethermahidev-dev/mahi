// Signs out: ends the Supabase session, clears the cookies, back to the sign-in page.
// POST from a "Sign out" button on this site only (a form on another site is refused).
// GET only when requireStaff sends someone here because their account isn't on the staff list:
// it checks that itself, so a link from another site can't sign a staff member out.

import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE, revokeSession, supabaseAs } from '@/lib/supabase';
import { parseRole } from '@/lib/guard';

function goTo(request: NextRequest, pathname: string, search = '') {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = search;
  return NextResponse.redirect(url, 303);
}

async function signOut(request: NextRequest, notStaff: boolean) {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (token) await revokeSession(token);
  const response = goTo(request, '/login', notStaff ? '?reason=not-staff' : '');
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (token) {
    const { data: role } = await supabaseAs(token).rpc('my_staff_role');
    if (parseRole(role)) return goTo(request, '/');
  }
  return signOut(request, !!token);
}

// The same check Next makes for server actions: the form must come from this site.
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  let sameSite = false;
  try {
    sameSite = !!origin && new URL(origin).host === host;
  } catch {
    // A missing or unreadable origin is refused.
  }
  if (!sameSite) return goTo(request, '/');
  return signOut(request, false);
}
