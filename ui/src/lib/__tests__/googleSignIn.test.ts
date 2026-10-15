import { readFileSync } from 'fs';
import { join } from 'path';
import {
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_WEB_CLIENT_ID,
  googleConfig,
  googleIdToken,
  googleSignInError,
  googleSignInShown,
  googleUrlScheme,
} from '../googleSignIn';

describe('googleSignInShown (when the Google button is on the welcome screen)', () => {
  const on = { flagOn: true, platform: 'ios', hasModule: true };

  it('shows on an iPhone with the module and the switch on', () => {
    expect(googleSignInShown(on)).toBe(true);
  });

  it('is hidden when the owner turns the switch off', () => {
    expect(googleSignInShown({ ...on, flagOn: false })).toBe(false);
  });

  it('is hidden on builds 10 to 13, which lack the module', () => {
    expect(googleSignInShown({ ...on, hasModule: false })).toBe(false);
  });

  it('is hidden on Android and the web', () => {
    expect(googleSignInShown({ ...on, platform: 'android' })).toBe(false);
    expect(googleSignInShown({ ...on, platform: 'web' })).toBe(false);
  });
});

describe('googleConfig (what the Google sign-in library is set up with)', () => {
  it('passes the iPhone client and the web client, which Supabase checks the token against', () => {
    expect(googleConfig()).toEqual({
      iosClientId: GOOGLE_IOS_CLIENT_ID,
      webClientId: GOOGLE_WEB_CLIENT_ID,
    });
    expect(GOOGLE_IOS_CLIENT_ID).toMatch(/\.apps\.googleusercontent\.com$/);
    expect(GOOGLE_WEB_CLIENT_ID).toMatch(/\.apps\.googleusercontent\.com$/);
    expect(GOOGLE_WEB_CLIENT_ID).not.toBe(GOOGLE_IOS_CLIENT_ID);
  });

  it('the build’s URL scheme is the iPhone client turned around (else Google can’t return)', () => {
    expect(googleUrlScheme('123-abc.apps.googleusercontent.com')).toBe(
      'com.googleusercontent.apps.123-abc'
    );
    // The scheme is baked into the build by app.config.js; the client ID can change by update.
    // If the two ever disagree, Google's sheet can't hand the sign-in back to Mahi.
    const config = readFileSync(join(__dirname, '../../../app.config.js'), 'utf8');
    expect(config).toContain(`iosUrlScheme: '${googleUrlScheme(GOOGLE_IOS_CLIENT_ID)}'`);
  });
});

describe('googleIdToken (the token from Google’s answer)', () => {
  it('gives the token from a finished sign-in', () => {
    expect(googleIdToken({ type: 'success', data: { idToken: 'abc' } })).toBe('abc');
  });

  it('gives null when the person closed Google’s sheet', () => {
    expect(googleIdToken({ type: 'cancelled', data: null })).toBeNull();
  });

  it('throws when Google says yes but sends no token (never signs in without one)', () => {
    expect(() => googleIdToken({ type: 'success', data: { idToken: null } })).toThrow();
    expect(() => googleIdToken({ type: 'success', data: { idToken: '' } })).toThrow();
  });
});

describe('googleSignInError', () => {
  const quiet = ['SIGN_IN_CANCELLED', 'IN_PROGRESS'];

  it('says nothing when the person cancels, or a sign-in is already open', () => {
    expect(googleSignInError({ code: 'SIGN_IN_CANCELLED' }, quiet)).toBeNull();
    expect(googleSignInError({ code: 'IN_PROGRESS' }, quiet)).toBeNull();
  });

  it('gives the connection message for a lost connection', () => {
    expect(googleSignInError(new Error('Network request failed'), quiet)).toBe(
      'Couldn’t reach Mahi. Check your connection and try again.'
    );
  });

  it('gives one plain message for anything else, never the raw error', () => {
    const text = googleSignInError(new Error('Passed nonce and nonce in id_token'), quiet);
    expect(text).toBe('Couldn’t sign you in with Google. Try again, or use your email.');
    expect(googleSignInError({ code: '-4' }, quiet)).toBe(text);
    expect(googleSignInError(null, quiet)).toBe(text);
  });
});
