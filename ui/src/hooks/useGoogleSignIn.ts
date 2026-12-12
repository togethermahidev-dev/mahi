import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { hasNativeGoogleAuth, loadGoogleAuth, type GoogleAuthSdk } from '@/lib/googleAuthModule';
import {
  googleConfig,
  googleIdToken,
  googleSignInError,
  googleSignInShown,
} from '@/lib/googleSignIn';
import { appleName } from '@/lib/appleSignIn';
import { fillSignUpName, saveNameOnAccount } from '@/lib/signInName';
import { Sentry, reportError } from '@/lib/sentry';
import { posthog } from '@/lib/posthog';

let configured = false;

/** Sets the library up once, just before the first sign-in (never at launch). */
function configureOnce(sdk: GoogleAuthSdk): void {
  if (configured) return;
  sdk.GoogleSignin.configure(googleConfig());
  configured = true;
}

/**
 * Google sign-in on the welcome screen. `shown` follows the rule in googleSignIn.ts (switch
 * `auth-google-signin`, iPhone, build 14+). `signIn` opens Google's sheet, then signs in to
 * Supabase with Google's identity token. A new account has no profile yet: App.tsx then opens
 * the same profile steps as an email sign-up, pre-filled with the name Google gave.
 *
 * No nonce: the library's free version can't pass one to Google, and Google's iPhone sign-in
 * puts its own in the token, so Supabase's Google provider has "Skip nonce check" on (owner
 * step, docs/integrations.md). The token is still checked against Mahi's client IDs.
 */
export function useGoogleSignIn(): {
  shown: boolean;
  /** The sign-in library is in this build. */
  ready: boolean;
  busy: boolean;
  error: string;
  /** True once signed in (also used to confirm it's you before deleting the account). */
  signIn: () => Promise<boolean>;
} {
  const flagOn = useFeatureFlag('auth-google-signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sdk = loadGoogleAuth();

  const signIn = useCallback(async (): Promise<boolean> => {
    if (!sdk || busy) return false;
    setError('');
    setBusy(true);
    try {
      configureOnce(sdk);
      const response = await sdk.GoogleSignin.signIn();
      const token = googleIdToken(response);
      if (!token) return false; // Closed Google's sheet: nothing to say.

      // Keep the name for the profile step before signing in (signing in moves straight on).
      const name = sdk.isSuccessResponse(response) ? appleName(response.data.user) : null;
      if (name) fillSignUpName(name);

      const { error: signInError } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token,
      });
      if (signInError) throw signInError;
      Sentry.addBreadcrumb({ category: 'auth', message: 'Signed in with Google', level: 'info' });
      posthog.capture('google_signin_completed');

      // Mahi's own session is all the app needs: drop Google's copy on the phone. Not awaited.
      sdk.GoogleSignin.signOut().catch((err) =>
        reportError(err, { flow: 'auth', action: 'googleSignOut', level: 'warning' })
      );

      if (name) await saveNameOnAccount(name, 'googleSaveName');
      return true;
    } catch (e) {
      const text = googleSignInError(e, [
        sdk.statusCodes.SIGN_IN_CANCELLED,
        sdk.statusCodes.IN_PROGRESS,
      ]);
      if (text) {
        reportError(e, { flow: 'auth', action: 'googleSignIn' });
        setError(text);
      }
      return false;
    } finally {
      setBusy(false);
    }
  }, [sdk, busy]);

  return {
    shown: googleSignInShown({ flagOn, platform: Platform.OS, hasModule: hasNativeGoogleAuth() }),
    ready: sdk != null,
    busy,
    error,
    signIn,
  };
}
