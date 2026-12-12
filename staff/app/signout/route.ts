// Signs out: ends the Supabase session, clears the cookies, back to the sign-in page.
// POST from a "Sign out" button on this site only (a form on another site is refused).
// GET only when requireStaff sends someone here because their account isn't on the staff list:
// it checks that itself, so a link from another site can't sign a staff member out.

import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE, revokeSession, supabaseAs } from '@/lib/supabase';
import { parseRole, sameSiteForm } from '@/lib/guard';
import { SEEN_COOKIE } from '@/lib/idle';

function goTo(request: NextRequest, pathname: string, search = '') {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = search;
  return NextResponse.redirect(url, 303);
}

async function signOut(request: NextRequest, reason: '' | 'not-staff' | 'idle') {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (token || refresh) await revokeSession(token, refresh);
  const response = goTo(request, '/login', reason ? `?reason=${reason}` : '');
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
  response.cookies.delete(SEEN_COOKIE);
  return response;
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (token) {
    const { data: role } = await supabaseAs(token).rpc('my_staff_role');
    if (parseRole(role)) return goTo(request, '/');
  }
  return signOut(request, token ? 'not-staff' : '');
}

// Only a form posted from this site may sign someone out (lib/guard.ts sameSiteForm, tested).
// The page's own idle sign-out (components/StaffLock.tsx) posts here too, with ?reason=idle.
export async function POST(request: NextRequest) {
  const sameSite = sameSiteForm({
    secFetchSite: request.headers.get('sec-fetch-site'),
    origin: request.headers.get('origin'),
    host: request.headers.get('x-forwarded-host') ?? request.headers.get('host'),
  });
  if (!sameSite) return goTo(request, '/');
  return signOut(request, request.nextUrl.searchParams.get('reason') === 'idle' ? 'idle' : '');
}
