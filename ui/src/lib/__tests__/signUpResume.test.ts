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
    step: 'username' as const,
    social: false,
    userId: null as string | null,
    savedAt: NOW - 5 * MIN,
    form: {
      email: 'sam@example.com',
      firstName: 'Sam',
      lastName: 'Lee',
      dobDD: '01',
      dobMM: '02',
      dobYYYY: '2000',
      contactNumber: '7700900123',
      username: 'samlee',
      displayName: '',
      fitnessGoals: ['strength'],
    },
    password: 'a-long-Passw0rd!',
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

  it('reopens at the saved screen while the checked code still works', () => {
    expect(resumeAt(saved(), null, NOW, null)).toEqual({
      step: 'username',
      then: null,
      keepCode: true,
      keepPassword: true,
    });
  });

  it('asks for a new code once the checked one is too old, then goes back to the saved screen', () => {
    expect(resumeAt(saved({ codeAt: NOW - 28 * MIN }), null, NOW, null)).toEqual({
      step: 'password',
      then: 'username',
      keepCode: false,
      keepPassword: false,
    });
    expect(resumeAt(saved({ code: '', codeAt: null }), null, NOW, null)).toEqual({
      step: 'password',
      then: 'username',
      keepCode: false,
      keepPassword: false,
    });
  });

  it('reopens the code screen only while the sent code can still be used', () => {
    expect(resumeAt(saved({ step: 'code' }), null, NOW, NOW - MIN)).toEqual({
      step: 'code',
      then: null,
      keepCode: false,
      keepPassword: true,
    });
    expect(resumeAt(saved({ step: 'code' }), null, NOW, null)).toEqual({
      step: 'password',
      then: null,
      keepCode: false,
      keepPassword: false,
    });
    // A code that still works is no use without the password that goes with it.
    expect(resumeAt(saved({ step: 'code', password: '' }), null, NOW, NOW - MIN)?.step).toBe(
      'password'
    );
  });

  it('reopens the email and password screens as they were, with the password field empty', () => {
    expect(resumeAt(saved({ step: 'email' }), null, NOW, null)).toMatchObject({
      step: 'email',
      keepPassword: false,
    });
    expect(resumeAt(saved({ step: 'password' }), null, NOW, NOW - MIN)).toMatchObject({
      step: 'password',
      keepPassword: false,
    });
  });

  it('keeps an Apple or Google sign-up at its saved screen, for that account only', () => {
    const s = saved({
      social: true,
      userId: 'apple-1',
      step: 'goals',
      password: '',
      code: '',
      codeAt: null,
    });
    expect(resumeAt(s, 'apple-1', NOW, null)).toEqual({
      step: 'goals',
      then: null,
      keepCode: false,
      keepPassword: false,
    });
    // Another Apple or Google account on the same phone never gets the first one's answers.
    expect(resumeAt(s, 'apple-2', NOW, null)).toBeNull();
    expect(resumeAt(s, null, NOW, null)).toBeNull();
  });

  it('starts again when the saved sign-up is old, of the other kind, or unknown', () => {
    expect(resumeAt(saved({ savedAt: NOW - 25 * 60 * MIN }), null, NOW, null)).toBeNull();
    expect(resumeAt(saved(), 'apple-1', NOW, null)).toBeNull();
    expect(resumeAt(saved({ step: 'email' }), 'apple-1', NOW, null)).toBeNull();
    expect(resumeAt(saved({ step: 'rest' as never }), null, NOW, null)).toBeNull();
  });
});

describe('saving on the phone', () => {
  it('keeps the sign-up in the keychain only, and reads it back', async () => {
    const m = load();
    await m.saveSignUp(saved());
    expect(await m.loadSignUp()).toEqual(saved());
    for (const v of plain.values()) {
      expect(v).not.toContain('Passw0rd');
      expect(v).not.toContain('samlee');
    }
    const { setItemAsync } = jest.requireMock('expo-secure-store');
    expect(setItemAsync.mock.calls[0][2]).toEqual({
      keychainAccessible: 'whenUnlockedThisDeviceOnly',
    });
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

  it('deletes a saved sign-up once it is a day old, the password with it', async () => {
    const m = load();
    await m.saveSignUp(saved({ savedAt: NOW - 25 * 60 * MIN }));
    expect(await m.loadSignUp(NOW)).toBeNull();
    expect(secure.size).toBe(0);
    expect(plain.size).toBe(0);
  });

  it('reopens an email sign-up only once an email was typed', async () => {
    const m = load();
    await m.saveSignUp(saved({ step: 'email', form: { ...saved().form, email: '' } }));
    expect(await m.hasSavedEmailSignUp(NOW)).toBe(false);
    await m.saveSignUp(saved({ step: 'email' }));
    expect(await m.hasSavedEmailSignUp(NOW)).toBe(true);
  });

  // The password is kept only while the emailed code still counts (S-126): "Show password" on a
  // reopened sign-up must never show a password typed long ago.
  it('never keeps the password on the email or password screen: no code needs it yet', async () => {
    const m = load();
    for (const step of ['email', 'password'] as const) {
      await m.saveSignUp(saved({ step, savedAt: NOW }));
      expect([...secure.values()].join()).not.toContain('Passw0rd');
      expect((await m.loadSignUp(NOW))?.password).toBe('');
    }
  });

  it('keeps the password while the checked code still counts', async () => {
    const m = load();
    await m.saveSignUp(saved());
    expect((await m.loadSignUp(NOW))?.password).toBe('a-long-Passw0rd!');
    await m.saveSignUp(saved({ step: 'code', savedAt: NOW - 2 * MIN, code: '', codeAt: null }));
    expect((await m.loadSignUp(NOW))?.password).toBe('a-long-Passw0rd!');
  });

  it('deletes the stored password and code once the checked code has run out, keeping the rest', async () => {
    const m = load();
    await m.saveSignUp(saved({ codeAt: NOW - 26 * MIN }));
    const back = await m.loadSignUp(NOW);
    expect(back).toEqual(saved({ codeAt: null, code: '', password: '' }));
    expect([...secure.values()].join()).not.toContain('Passw0rd');
    expect([...secure.values()].join()).not.toContain('123456');
  });

  it('deletes the stored password once the code waiting on the code screen has run out', async () => {
    const m = load();
    await m.saveSignUp(saved({ step: 'code', savedAt: NOW - 11 * MIN, code: '', codeAt: null }));
    expect((await m.loadSignUp(NOW))?.password).toBe('');
    expect([...secure.values()].join()).not.toContain('Passw0rd');
  });

  it('ignores a damaged saved sign-up', async () => {
    const m = load();
    await m.saveSignUp(saved());
    for (const k of secure.keys()) secure.set(k, '{"step":3}');
    expect(await m.loadSignUp()).toBeNull();
  });
});

describe('signing in drops what is no longer needed', () => {
  it('drops an email sign-up as soon as anyone is signed in', async () => {
    const m = load();
    await m.saveSignUp(saved());
    await m.dropSavedSignUp({ userId: 'user-1', hasProfile: false });
    expect(secure.size).toBe(0);
  });

  it("drops another account's Apple or Google sign-up, keeps this account's until its profile exists", async () => {
    const m = load();
    const social = saved({ social: true, userId: 'apple-1', password: '', code: '', codeAt: null });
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
