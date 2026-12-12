// Who may use the staff portal, and what each role may do. Pure functions with no packages so
// node's test runner can check them (guard.test.ts). The server is the real gate: every staff
// RPC refuses non-staff ("42501 staff only") and moderators calling ban/unban ("42501 admins
// only"); these rules decide what the portal shows and who it lets in. See docs/moderation.md.

export type StaffRole = 'admin' | 'moderator';

export type StaffAction =
  | 'review_report'
  | 'dismiss_report'
  | 'hide_post'
  | 'unhide_post'
  | 'remove_comment'
  | 'restore_comment'
  | 'remove_message'
  | 'restore_message'
  | 'warn_user'
  | 'suspend_user'
  | 'ban_user'
  | 'unban_user';

const ADMIN_ONLY: ReadonlySet<StaffAction> = new Set(['ban_user', 'unban_user']);

/** The value of my_staff_role(), checked: only 'admin' or 'moderator' count. */
export function parseRole(value: unknown): StaffRole | null {
  return value === 'admin' || value === 'moderator' ? value : null;
}

/**
 * What to do with a request: let it in, send to sign-in, sign a non-staff person out, or send
 * staff who have only given their password to the authenticator-code step. Staff pages need the
 * session's assurance level to be aal2 (password + code), from the authenticator app the owner's
 * set-up code approved (`appApproved`, false when another app is set up); the database checks both.
 */
export function accessFor(input: {
  signedIn: boolean;
  role: StaffRole | null;
  aal: string | null;
  appApproved?: boolean;
}): 'allow' | 'sign-in' | 'sign-out' | 'second-step' {
  if (!input.signedIn) return 'sign-in';
  if (!input.role) return 'sign-out';
  return input.aal === 'aal2' && input.appApproved !== false ? 'allow' : 'second-step';
}

export type Factor = { id: string; factor_type: string; status: string };

/**
 * The code step after the password. `approvedId` is the app the owner's set-up code approved
 * (staff_users.approved_factor_id; undefined when not known). Any other verified authenticator
 * app blocks the step: the database gives it no staff rights, so only the owner can sort it out.
 * Otherwise: done at aal2, else a code from the set-up app, else set one up.
 */
export function secondStep(
  aal: string | null,
  factors: readonly Factor[] | undefined,
  approvedId?: string | null,
): { step: 'done' } | { step: 'code'; factorId: string } | { step: 'enrol' } | { step: 'blocked' } {
  const apps = (factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
  if (approvedId !== undefined && apps.some((f) => f.id !== approvedId)) return { step: 'blocked' };
  if (aal === 'aal2') return { step: 'done' };
  return apps.length ? { step: 'code', factorId: apps[0].id } : { step: 'enrol' };
}

/** Does the account have no verified authenticator app other than the approved one? */
export function appApproved(factors: readonly Factor[] | undefined, approvedId: string | null | undefined): boolean {
  return secondStep(null, factors, approvedId ?? null).step !== 'blocked';
}

/** staff_approve_factor's answer in plain words, or null when the new app was approved. */
export function setUpRefusal(approved: unknown, error: { code?: unknown } | null): string | null {
  if (!error && approved === true) return null;
  // The sixth try in the hour: the set-up code (good for 24 hours) still works after the wait.
  if (error?.code === '54000') return 'Too many tries. Wait an hour, then try again with the same set-up code.';
  return !error && approved === false
    ? 'That set-up code is wrong or has expired. Ask the owner for a new one.'
    : "The set-up couldn't be finished. Ask the owner for a new set-up code.";
}

/** The 6 digits typed in (spaces allowed), or null. */
export function readCode(value: string | null | undefined): string | null {
  const code = (value ?? '').replace(/ /g, '');
  return /^[0-9]{6}$/.test(code) ? code : null;
}

export function canDo(role: StaffRole | null, action: StaffAction): boolean {
  if (!role) return false;
  return role === 'admin' || !ADMIN_ONLY.has(action);
}

export const HOME = '/';

/** Where to go after signing in: only a path on this site, never back to the sign-in page. */
export function safeNext(next: string | null | undefined): string {
  // Browsers drop tabs and newlines inside a URL ("/\t/evil" becomes "//evil"), so refuse any
  // control character before checking the start.
  if (!next || /[\u0000-\u001f\u007f]/.test(next)) return HOME;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return HOME;
  if (next === '/login' || next.startsWith('/login?') || next.startsWith('/login/')) return HOME;
  return next;
}

// A token's claims, unchecked: only use them for a token Supabase Auth has already accepted.
function claims(token: string | undefined): Record<string, unknown> | null {
  try {
    const payload = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

/** True when a Supabase access token ends within a minute (or can't be read) and needs refreshing. */
export function tokenExpiresSoon(token: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const exp = claims(token)?.exp;
  return typeof exp !== 'number' || exp - nowSeconds < 60;
}

/** The session's assurance level from its access token: 'aal1' (password) or 'aal2' (password + code). */
export function tokenAal(token: string | undefined): string | null {
  const aal = claims(token)?.aal;
  return typeof aal === 'string' ? aal : null;
}

/**
 * Did this form post come from this site? For sign-out (a plain form, so not covered by Next's
 * server-action check). Browsers that send Sec-Fetch-Site are trusted on it alone: only
 * "same-origin" passes, whatever Origin says (it can be "null" under some referrer policies).
 * Older browsers without it: the Origin's host must be this host. Anything else is refused.
 */
export function sameSiteForm(input: { secFetchSite: string | null; origin: string | null; host: string | null }): boolean {
  if (input.secFetchSite !== null) return input.secFetchSite === 'same-origin';
  if (!input.origin || !input.host) return false;
  try {
    return new URL(input.origin).host === input.host;
  } catch {
    return false;
  }
}
