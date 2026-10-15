/**
 * Google sign-in — the pure rules (no native imports, so they're unit-tested in
 * src/lib/__tests__/googleSignIn.test.ts). The native side is in src/lib/googleAuthModule.ts and
 * src/hooks/useGoogleSignIn.ts. A new account goes through the same profile steps as a new
 * Apple account (`profileStep` in appleSignIn.ts).
 */
import { authErrorText } from '@/lib/account';

/**
 * Google Cloud OAuth clients (not secret; Google's own apps ship theirs). The iPhone client signs
 * the person in; the web client is what Supabase's Google provider is set up with. Both can change
 * by update, but the iPhone client's turned-around form is baked into the build as its URL scheme
 * (app.config.js, the google-signin plugin), so a new iPhone client needs a new build.
 */
export const GOOGLE_IOS_CLIENT_ID =
  '951153820499-2ci6or7hpikj9ga6cfv8ajt8vs488dgf.apps.googleusercontent.com';
export const GOOGLE_WEB_CLIENT_ID =
  '951153820499-isrnj5u7e3liq877c0ts761lbpktrodt.apps.googleusercontent.com';

/** What `GoogleSignin.configure` gets. Default scopes (email and profile) are all Mahi needs. */
export function googleConfig(): { iosClientId: string; webClientId: string } {
  return { iosClientId: GOOGLE_IOS_CLIENT_ID, webClientId: GOOGLE_WEB_CLIENT_ID };
}

/** The URL scheme Google's sheet returns to: the client ID turned around. */
export function googleUrlScheme(clientId: string): string {
  return clientId.split('.').reverse().join('.');
}

/**
 * Whether the Google button shows on the welcome screen: the owner's switch `auth-google-signin`
 * is on, this is an iPhone and the build has the native module (build 14+; OTAs also reach
 * builds 10 to 13, which don't).
 */
export function googleSignInShown(input: {
  flagOn: boolean;
  platform: string;
  hasModule: boolean;
}): boolean {
  return input.flagOn && input.platform === 'ios' && input.hasModule;
}

/**
 * The identity token from Google's answer to `signIn`: null when the person closed the sheet.
 * A yes with no token throws, so nothing signs in without one.
 */
export function googleIdToken(
  response: { type: 'success'; data: { idToken: string | null } } | { type: string; data: unknown }
): string | null {
  if (response.type !== 'success') return null;
  const token = (response.data as { idToken?: unknown } | null)?.idToken;
  if (typeof token !== 'string' || !token) throw new Error('Google gave no identity token');
  return token;
}

const GOOGLE_FAILED = 'Couldn’t sign you in with Google. Try again, or use your email.';

/**
 * What to show when Google sign-in fails: nothing for the `quiet` codes (the person cancelled, or
 * a sign-in is already open; the library's `statusCodes`), the usual connection line for a lost
 * connection, else one plain line (never Google's or the server's own words).
 */
export function googleSignInError(raw: unknown, quiet: readonly string[]): string | null {
  const e = (raw ?? {}) as { code?: unknown; message?: unknown };
  if (typeof e.code === 'string' && quiet.includes(e.code)) return null;
  const message = typeof e.message === 'string' ? e.message : '';
  const connection = authErrorText(message, 'login');
  if (connection === authErrorText('network', 'login')) return connection;
  return GOOGLE_FAILED;
}
