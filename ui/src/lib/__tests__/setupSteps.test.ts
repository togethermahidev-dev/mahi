/**
 * The setup screens after the account is made, like Bump's (owner, 2026-12-13): the mates card,
 * permissions, the share link, "You might know them", then the accountable screen. Owed only to
 * an account just made on this phone; a killed app reopens at the screen it was on.
 */
const plain = new Map<string, string>();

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

import {
  SETUP_STEPS,
  finishSetup,
  loadSetupStep,
  markSetupOwed,
  saveSetupStep,
  setupStepAfter,
  signInOwingSetup,
} from '../setupSteps';

beforeEach(async () => {
  plain.clear();
  // This app run's memory of the mark is read first: each test starts with nothing owed.
  await finishSetup('u1');
  await finishSetup('u2');
});

describe('setup steps', () => {
  it('runs in Bump order and ends with the accountable screen', () => {
    expect(SETUP_STEPS).toEqual(['about', 'card', 'permissions', 'share', 'mates', 'accountable']);
    expect(setupStepAfter('about')).toBe('card');
    expect(setupStepAfter('card')).toBe('permissions');
    expect(setupStepAfter('mates')).toBe('accountable');
    expect(setupStepAfter('accountable')).toBeNull();
  });

  it('is owed only once an account is made on this phone', async () => {
    expect(await loadSetupStep('u1')).toBeNull();
    await markSetupOwed('u1');
    expect(await loadSetupStep('u1')).toBe('about');
    expect(await loadSetupStep('u2')).toBeNull();
  });

  it('reopens at the screen it was left on, for that account only', async () => {
    await markSetupOwed('u1');
    await saveSetupStep('u1', 'share');
    expect(await loadSetupStep('u1')).toBe('share');
    await saveSetupStep('u2', 'mates');
    expect(await loadSetupStep('u2')).toBeNull();
  });

  it('is gone once finished', async () => {
    await markSetupOwed('u1');
    await finishSetup('u1');
    expect(await loadSetupStep('u1')).toBeNull();
  });

  it('ignores anything damaged', async () => {
    plain.set('@mahi:setup', JSON.stringify({ userId: 'u1', step: 'nonsense' }));
    expect(await loadSetupStep('u1')).toBeNull();
    plain.set('@mahi:setup', '{oops');
    expect(await loadSetupStep('u1')).toBeNull();
  });
});

/**
 * The app has to know at once, as the account opens, whether setup is owed: reading it then would
 * show a blank page between the splash and the intro. The saved step is read once while the splash
 * is up (`primeSetupSteps`), and every change after that is known straight away.
 */
describe('setupStepNow — known at once after one read', () => {
  type Steps = typeof import('../setupSteps');
  // A new copy of the module each time: what it has read lives in the module.
  const fresh = (): Steps => {
    let steps!: Steps;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      steps = require('../setupSteps') as Steps;
    });
    return steps;
  };

  it('is unknown until the saved step is read', async () => {
    const steps = fresh();
    expect(steps.setupStepNow('u1')).toBeUndefined();
    await steps.primeSetupSteps();
    expect(steps.setupStepNow('u1')).toBeNull();
  });

  it('gives the saved step for its own account only', async () => {
    plain.set('@mahi:setup', JSON.stringify({ userId: 'u1', step: 'share' }));
    const steps = fresh();
    await steps.primeSetupSteps();
    expect(steps.setupStepNow('u1')).toBe('share');
    expect(steps.setupStepNow('u2')).toBeNull();
  });

  it('knows a new account owes setup as soon as it is marked, before the write lands', async () => {
    const steps = fresh();
    await steps.primeSetupSteps();
    const writing = steps.markSetupOwed('u1');
    expect(steps.setupStepNow('u1')).toBe('about');
    await writing;
    expect(await steps.loadSetupStep('u1')).toBe('about');
  });

  it('keeps a mark made while the first read is still going', async () => {
    const steps = fresh();
    const reading = steps.primeSetupSteps();
    await steps.markSetupOwed('u1');
    await reading;
    expect(steps.setupStepNow('u1')).toBe('about');
  });

  it('follows the screens and forgets it once finished', async () => {
    const steps = fresh();
    await steps.primeSetupSteps();
    await steps.markSetupOwed('u1');
    await steps.saveSetupStep('u1', 'mates');
    expect(steps.setupStepNow('u1')).toBe('mates');
    await steps.finishSetup('u1');
    expect(steps.setupStepNow('u1')).toBeNull();
  });

  it('counts a read that failed as nothing owed', async () => {
    plain.set('@mahi:setup', '{oops');
    const steps = fresh();
    await steps.primeSetupSteps();
    expect(steps.setupStepNow('u1')).toBeNull();
  });
});

// An email sign-up learns the new account's id only from the sign-in itself, and the app sees the
// session (and reads whether setup is owed) before that sign-in call returns. So the read waits
// for the mark, and the mark is made as the sign-in returns.
describe('a new account signing in', () => {
  it('owes setup by the time the app first reads it for the new session', async () => {
    let appRead: Promise<string | null> | null = null;
    const result = await signInOwingSetup(async () => {
      // The session lands here: the app reads straight away, before the id is handed back.
      appRead = loadSetupStep('u1');
      return { userId: 'u1' };
    });
    expect(result).toEqual({ userId: 'u1' });
    expect(await appRead).toBe('about');
  });

  it('App.tsx’s instant read already says setup is owed while the sign-in runs', async () => {
    // A fresh copy, read once at launch with nothing owed, as on a new install.
    let steps!: typeof import('../setupSteps');
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      steps = require('../setupSteps') as typeof import('../setupSteps');
    });
    await steps.primeSetupSteps();
    expect(steps.setupStepNow('u1')).toBeNull();
    let instant: string | null | undefined;
    await steps.signInOwingSetup(async () => {
      // The session lands here and App.tsx renders: it asks setupStepNow, which can't wait.
      instant = steps.setupStepNow('u1');
      return { userId: 'u1' };
    });
    expect(instant).toBe('about');
    expect(steps.setupStepNow('u1')).toBe('about');
  });

  it('a sign-in that fails owes nothing and never holds the app', async () => {
    let appRead: Promise<string | null> | null = null;
    await expect(
      signInOwingSetup(async () => {
        appRead = loadSetupStep('u1');
        throw new Error('Token has expired or is invalid');
      })
    ).rejects.toThrow('Token has expired');
    expect(await appRead).toBeNull();
    expect(await loadSetupStep('u1')).toBeNull();
  });

  it('owes setup to the account that signed in, not another', async () => {
    let otherRead: Promise<string | null> | null = null;
    await signInOwingSetup(async () => {
      otherRead = loadSetupStep('u2');
      return { userId: 'u1' };
    });
    expect(await otherRead).toBeNull();
    expect(await loadSetupStep('u1')).toBe('about');
  });

  it('a mark that can’t be saved is reported, the sign-in still stands, and setup shows this time', async () => {
    const storage = jest.requireMock('@react-native-async-storage/async-storage').default;
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    const failed = jest.fn();
    let appRead: Promise<string | null> | null = null;
    const result = await signInOwingSetup(async () => {
      appRead = loadSetupStep('u1');
      return { userId: 'u1' };
    }, failed);
    expect(result).toEqual({ userId: 'u1' });
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }));
    expect(await appRead).toBe('about');
    expect(await loadSetupStep('u1')).toBe('about');
  });

  it('with no sign-up signing in, reading never waits', async () => {
    jest.useFakeTimers();
    try {
      await markSetupOwed('u1');
      expect(await loadSetupStep('u1')).toBe('about');
    } finally {
      jest.useRealTimers();
    }
  });
});
