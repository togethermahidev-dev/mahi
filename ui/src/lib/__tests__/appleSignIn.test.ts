import { createHash, randomBytes } from 'crypto';
import {
  appleName,
  appleNonce,
  appleSignInError,
  appleSignInShown,
  socialProvider,
  profileStep,
  PROFILE_LOAD_ERROR,
} from '../appleSignIn';

const sha256 = async (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('appleSignInShown (when the Apple button is on the welcome screen)', () => {
  const on = { flagOn: true, platform: 'ios', hasModule: true, available: true };

  it('shows on an iPhone with the module, Apple sign-in available and the switch on', () => {
    expect(appleSignInShown(on)).toBe(true);
  });

  it('is hidden when the owner turns the switch off', () => {
    expect(appleSignInShown({ ...on, flagOn: false })).toBe(false);
  });

  it('is hidden on builds 10 to 12, which lack the module', () => {
    expect(appleSignInShown({ ...on, hasModule: false })).toBe(false);
  });

  it('is hidden on Android and the web', () => {
    expect(appleSignInShown({ ...on, platform: 'android' })).toBe(false);
    expect(appleSignInShown({ ...on, platform: 'web' })).toBe(false);
  });

  it('is hidden until the phone says Apple sign-in works, and when it says no', () => {
    expect(appleSignInShown({ ...on, available: null })).toBe(false);
    expect(appleSignInShown({ ...on, available: false })).toBe(false);
  });
});

describe('appleNonce', () => {
  it('sends Apple the SHA-256 of the raw nonce, and keeps the raw one for Supabase', async () => {
    const { raw, hashed } = await appleNonce(new Uint8Array(randomBytes(32)), sha256);
    expect(raw).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).toBe(createHash('sha256').update(raw).digest('hex'));
    expect(hashed).not.toBe(raw);
  });

  it('is different each time it gets different bytes', async () => {
    const a = await appleNonce(new Uint8Array(32).fill(1), sha256);
    const b = await appleNonce(new Uint8Array(32).fill(2), sha256);
    expect(a.raw).not.toBe(b.raw);
  });

  it('refuses too few random bytes', async () => {
    await expect(appleNonce(new Uint8Array(8), sha256)).rejects.toThrow();
  });
});

describe('appleSignInError', () => {
  it('says nothing when the person cancels', () => {
    expect(appleSignInError({ code: 'ERR_REQUEST_CANCELED' })).toBeNull();
  });

  it('gives the connection message for a lost connection', () => {
    expect(appleSignInError(new Error('Network request failed'))).toBe(
      'Couldn’t reach Mahi. Check your connection and try again.'
    );
  });

  it('gives one plain message for anything else, never the raw error', () => {
    const text = appleSignInError(new Error('Unacceptable audience in id_token'));
    expect(text).toBe('Couldn’t sign you in with Apple. Try again, or use your email.');
    expect(appleSignInError({ code: 'ERR_REQUEST_FAILED' })).toBe(text);
    expect(appleSignInError(null)).toBe(text);
  });
});

describe('appleName (the name Apple gives on the first sign-in only)', () => {
  it('splits into first, last and display name', () => {
    expect(appleName({ givenName: ' Sam ', familyName: 'Lee', middleName: null })).toEqual({
      firstName: 'Sam',
      lastName: 'Lee',
      displayName: 'Sam Lee',
    });
  });

  it('copes with a missing part or no name at all', () => {
    expect(appleName({ givenName: 'Sam', familyName: null })).toEqual({
      firstName: 'Sam',
      lastName: '',
      displayName: 'Sam',
    });
    expect(appleName(null)).toEqual({ firstName: '', lastName: '', displayName: '' });
  });

  it('reads the copy kept on the account (user metadata) the same way', () => {
    expect(appleName({ given_name: 'Sam', family_name: 'Lee' })).toEqual({
      firstName: 'Sam',
      lastName: 'Lee',
      displayName: 'Sam Lee',
    });
  });
});

describe('socialProvider (an account made with, or linked to, Apple or Google)', () => {
  it('is apple for an account made or linked with Apple', () => {
    expect(socialProvider({ app_metadata: { provider: 'apple' } })).toBe('apple');
    expect(
      socialProvider({ app_metadata: { provider: 'email', providers: ['email', 'apple'] } })
    ).toBe('apple');
  });

  it('is google for an account made or linked with Google', () => {
    expect(socialProvider({ app_metadata: { provider: 'google' } })).toBe('google');
    expect(
      socialProvider({ app_metadata: { provider: 'email', providers: ['email', 'google'] } })
    ).toBe('google');
  });

  it('is null for an email account or no account', () => {
    expect(
      socialProvider({ app_metadata: { provider: 'email', providers: ['email'] } })
    ).toBeNull();
    expect(socialProvider({ app_metadata: {} })).toBeNull();
    expect(socialProvider(null)).toBeNull();
  });
});

describe('profileStep (an Apple or Google account with no profile yet goes through the profile steps)', () => {
  it('waits while the profile is loading, so the camera never flashes up first', () => {
    expect(profileStep({ social: true, status: 'loading', hasProfile: false })).toBe('wait');
  });

  it('asks for the profile when an Apple or Google account has none', () => {
    expect(profileStep({ social: true, status: 'missing', hasProfile: false })).toBe('profile');
  });

  it('goes into the app once the profile is saved', () => {
    expect(profileStep({ social: true, status: 'missing', hasProfile: true })).toBe('app');
    expect(profileStep({ social: true, status: 'present', hasProfile: true })).toBe('app');
  });

  // Walkthrough 2026-10-07: an Apple account let into the app with no profile can't post, and
  // nothing says why. After the read has been tried twice, a plain error with Try again.
  it('a failed profile read shows the error step, not the app with no profile', () => {
    expect(profileStep({ social: true, status: 'error', hasProfile: false })).toBe('error');
    expect(profileStep({ social: true, status: 'error', hasProfile: true })).toBe('app');
  });

  it('says what went wrong in plain words', () => {
    expect(PROFILE_LOAD_ERROR).toEqual({
      title: 'Couldn’t load your profile',
      body: 'Check your connection and try again.',
      button: 'Try again',
    });
  });

  // An email account with no profile (the app was killed mid-way, or older data) gets the same
  // profile screens, so it never reaches the app unable to post.
  it('sends an email account with no profile to the profile screens too', () => {
    expect(profileStep({ social: false, status: 'loading', hasProfile: false })).toBe('wait');
    expect(profileStep({ social: false, status: 'missing', hasProfile: false })).toBe('profile');
    expect(profileStep({ social: false, status: 'error', hasProfile: false })).toBe('error');
    expect(profileStep({ social: false, status: 'present', hasProfile: true })).toBe('app');
  });

  it('never flashes the profile screens while this app run is saving its own sign-up', () => {
    for (const status of ['loading', 'missing', 'error'] as const) {
      expect(profileStep({ social: false, status, hasProfile: false, savingSignUp: true })).toBe(
        'app'
      );
    }
    expect(profileStep({ social: false, status: 'missing', hasProfile: false, savingSignUp: false })).toBe(
      'profile'
    );
  });
});
