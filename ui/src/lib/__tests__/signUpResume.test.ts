/**
 * A half-finished sign-up reopens at the screen it was left on (owner, 2026-12-13: tapping the
 * lock-screen card or the Dynamic Island "opens the mahi app at the onboarding step they were
 * in"). Kept only in the keychain, never in plain storage (docs/security.md).
 */
const expoModules: Record<string, unknown> = {};
const secure = new Map<string, string>();
const plain = new Map<string, string>();

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => expoModules[name] ?? null,
}));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'whenUnlockedThisDeviceOnly',
  getItemAsync: jest.fn(async (k: string) => secure.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    secure.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    secure.delete(k);
  }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => plain.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      plain.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      plain.delete(k);
    }),
  },
}));
jest.mock('@/lib/sentry', () => ({ reportError: jest.fn() }));

type Mod = typeof import('@/lib/signUpResume');

function load(): Mod {
  let mod: Mod | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/lib/signUpResume');
  });
  return mod!;
}

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const MIN = 60 * 1000;

function saved(over: Partial<import('@/lib/signUpResume').SavedSignUp> = {}) {
  return {
    step: 'code' as import('@/lib/signUpSteps').SignUpStep,
    social: false,
    userId: null as string | null,
    savedAt: NOW - 5 * MIN,
    form: {
      firstName: 'Sam',
      lastName: 'Lee',
      username: 'samlee',
      displayName: '',
      age: '27',
      contactNumber: '7700900123',
      fitnessGoals: ['strength'],
      email: 'sam@example.com',
    },
    code: '123456',
    codeAt: NOW - 5 * MIN,
    ...over,
  };
}

beforeEach(() => {
  secure.clear();
  plain.clear();
  expoModules.ExpoSecureStore = {};
});

describe('resumeAt', () => {
  const { resumeAt } = load();

  it('an email account with no profile reopens its own sign-up on the profile screens, pre-filled', () => {
    expect(resumeAt(saved(), 'user-1', NOW, null, 'SAM@example.com')).toEqual({
      step: 'name',
      keepCode: false,
    });
  });

  it('reopens at the saved screen, with the typed answers', () => {
    for (const step of ['name', 'username', 'age', 'goals', 'email'] as const) {
      expect(resumeAt(saved({ step, code: '', codeAt: null }), null, NOW, null)).toEqual({
        step,
        keepCode: false,
      });
    }
  });

  // The code is the last screen: a checked code whose account wasn't made yet (no connection, say)
  // is kept while complete-signup still accepts it, so it can be finished without a new email.
  it('keeps a checked code while the account can still be made with it', () => {
    expect(resumeAt(saved(), null, NOW, null)).toEqual({ step: 'code', keepCode: true });
    expect(resumeAt(saved({ codeAt: NOW - 28 * MIN }), null, NOW, null)).toEqual({
      step: 'email',
      keepCode: false,
    });
  });

  it('reopens the code screen only while the sent code can still be used, else the email', () => {
    const waiting = saved({ code: '', codeAt: null });
    expect(resumeAt(waiting, null, NOW, NOW - MIN)).toEqual({ step: 'code', keepCode: false });
    expect(resumeAt(waiting, null, NOW, null)).toEqual({ step: 'email', keepCode: false });
  });

  it('keeps an Apple or Google sign-up at its saved screen, for that account only', () => {
    const s = saved({ social: true, userId: 'apple-1', step: 'goals', code: '', codeAt: null });
    expect(resumeAt(s, 'apple-1', NOW, null)).toEqual({ step: 'goals', keepCode: false });
    // Another Apple or Google account on the same phone never gets the first one's answers.
    expect(resumeAt(s, 'apple-2', NOW, null)).toBeNull();
    expect(resumeAt(s, null, NOW, null)).toBeNull();
  });

  it('starts again when the saved sign-up is old, of the other kind, or unknown', () => {
    expect(resumeAt(saved({ savedAt: NOW - 25 * 60 * MIN }), null, NOW, null)).toBeNull();
    expect(resumeAt(saved(), 'user-1', NOW, null, 'other@example.com')).toBeNull();
    expect(resumeAt(saved(), 'apple-1', NOW, null)).toBeNull();
    expect(resumeAt(saved({ step: 'email' }), 'apple-1', NOW, null)).toBeNull();
    for (const gone of ['password', 'birthday', 'accountable', 'rest']) {
      expect(resumeAt(saved({ step: gone as never }), null, NOW, null)).toBeNull();
    }
  });
});

describe('saving on the phone', () => {
  it('keeps the sign-up in the keychain only, and reads it back', async () => {
    const m = load();
    await m.saveSignUp(saved());
    expect(await m.loadSignUp()).toEqual(saved());
    for (const v of plain.values()) {
      expect(v).not.toContain('samlee');
      expect(v).not.toContain('sam@example.com');
    }
    const { setItemAsync } = jest.requireMock('expo-secure-store');
    expect(setItemAsync.mock.calls[0][2]).toEqual({
      keychainAccessible: 'whenUnlockedThisDeviceOnly',
    });
  });

  // No password at all (owner, 2026-12-13): nothing called a password is ever written.
  it('keeps no password at all', async () => {
    const m = load();
    await m.saveSignUp({ ...saved(), password: 'a-long-Passw0rd!' } as never);
    const kept = [...secure.values()].join();
    expect(kept).not.toMatch(/password/i);
    expect(kept).not.toContain('Passw0rd');
  });

  it('deletes, unread, a sign-up saved by the version that kept a password', async () => {
    const m = load();
    const old = {
      step: 'username',
      social: false,
      userId: null,
      savedAt: NOW - MIN,
      form: {
        email: 'sam@example.com',
        firstName: 'Sam',
        lastName: 'Lee',
        dobDD: '01',
        dobMM: '02',
        dobYYYY: '2000',
        contactNumber: '',
        username: 'samlee',
        displayName: '',
        fitnessGoals: [],
      },
      password: 'a-long-Passw0rd!',
      code: '123456',
      codeAt: NOW - MIN,
    };
    secure.set('mahi.signup', JSON.stringify(old));
    plain.set('@mahi:signup_saved', '1');
    expect(await m.loadSignUp(NOW)).toBeNull();
    expect(secure.size).toBe(0);
    expect(plain.size).toBe(0);
  });

  it('saves nothing on builds without the keychain module', async () => {
    delete expoModules.ExpoSecureStore;
    const m = load();
    await m.saveSignUp(saved());
    expect(secure.size).toBe(0);
    expect(plain.size).toBe(0);
    expect(await m.loadSignUp()).toBeNull();
  });

  it('drops a sign-up a deleted copy of the app left in the keychain', async () => {
    const m = load();
    await m.saveSignUp(saved());
    plain.clear(); // deleting the app empties plain storage; the keychain keeps its items
    expect(await m.loadSignUp()).toBeNull();
    expect(secure.size).toBe(0);
  });

  it('clears both on finish or close', async () => {
    const m = load();
    await m.saveSignUp(saved());
    await m.clearSignUp();
    expect(secure.size).toBe(0);
    expect(plain.size).toBe(0);
    expect(await m.loadSignUp()).toBeNull();
  });

  it('deletes a saved sign-up once it is a day old', async () => {
    const m = load();
    await m.saveSignUp(saved({ savedAt: NOW - 25 * 60 * MIN }));
    expect(await m.loadSignUp(NOW)).toBeNull();
    expect(secure.size).toBe(0);
    expect(plain.size).toBe(0);
  });

  // The email comes near the end now: an email sign-up reopens once anything was typed.
  it('reopens an email sign-up only once something was typed', async () => {
    const m = load();
    const empty = { ...saved().form, firstName: '', lastName: '', username: '', age: '', email: '' };
    await m.saveSignUp(saved({ step: 'name', form: empty, code: '', codeAt: null }));
    expect(await m.hasSavedEmailSignUp(NOW)).toBe(false);
    await m.saveSignUp(
      saved({ step: 'name', form: { ...empty, firstName: 'Sam' }, code: '', codeAt: null })
    );
    expect(await m.hasSavedEmailSignUp(NOW)).toBe(true);
  });

  it('never keeps a code away from the code screen', async () => {
    const m = load();
    await m.saveSignUp(saved({ step: 'email', savedAt: NOW }));
    expect([...secure.values()].join()).not.toContain('123456');
    expect(await m.loadSignUp(NOW)).toMatchObject({ code: '', codeAt: null });
  });

  it('keeps the checked code while it still counts, and deletes it once it has run out', async () => {
    const m = load();
    await m.saveSignUp(saved());
    expect((await m.loadSignUp(NOW))?.code).toBe('123456');
    await m.saveSignUp(saved({ codeAt: NOW - 26 * MIN }));
    expect(await m.loadSignUp(NOW)).toEqual(saved({ codeAt: null, code: '' }));
    expect([...secure.values()].join()).not.toContain('123456');
  });

  it('ignores a damaged saved sign-up', async () => {
    const m = load();
    await m.saveSignUp(saved());
    for (const k of secure.keys()) secure.set(k, '{"step":3}');
    expect(await m.loadSignUp()).toBeNull();
  });
});

describe('signing in drops what is no longer needed', () => {
  it('drops an email sign-up when another account signs in, or once the profile exists', async () => {
    const m = load();
    await m.saveSignUp(saved());
    await m.dropSavedSignUp({ userId: 'user-1', hasProfile: false, email: 'other@example.com' });
    expect(secure.size).toBe(0);
    await m.saveSignUp(saved());
    await m.dropSavedSignUp({ userId: 'user-1', hasProfile: false });
    expect(secure.size).toBe(0);
    await m.saveSignUp(saved());
    await m.dropSavedSignUp({ userId: 'user-1', hasProfile: true, email: 'sam@example.com' });
    expect(secure.size).toBe(0);
  });

  it("keeps this account's email sign-up (without the code) until its profile exists", async () => {
    const m = load();
    await m.saveSignUp(saved({ code: '', codeAt: null }));
    await m.dropSavedSignUp({ userId: 'user-1', hasProfile: false, email: ' Sam@Example.com ' });
    expect(secure.size).toBe(1);
  });

  it("drops another account's Apple or Google sign-up, keeps this account's until its profile exists", async () => {
    const m = load();
    const social = saved({ social: true, userId: 'apple-1', step: 'goals', code: '', codeAt: null });
    await m.saveSignUp(social);
    await m.dropSavedSignUp({ userId: 'apple-1', hasProfile: false });
    expect(await m.loadSignUp(NOW)).toEqual(social);
    await m.dropSavedSignUp({ userId: 'apple-1', hasProfile: true });
    expect(secure.size).toBe(0);
    await m.saveSignUp(social);
    await m.dropSavedSignUp({ userId: 'apple-2', hasProfile: false });
    expect(secure.size).toBe(0);
  });
});
