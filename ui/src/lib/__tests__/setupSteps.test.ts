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
} from '../setupSteps';

beforeEach(() => plain.clear());

describe('setup steps', () => {
  it('runs in Bump order and ends with the accountable screen', () => {
    expect(SETUP_STEPS).toEqual(['card', 'permissions', 'share', 'mates', 'accountable']);
    expect(setupStepAfter('card')).toBe('permissions');
    expect(setupStepAfter('mates')).toBe('accountable');
    expect(setupStepAfter('accountable')).toBeNull();
  });

  it('is owed only once an account is made on this phone', async () => {
    expect(await loadSetupStep('u1')).toBeNull();
    await markSetupOwed('u1');
    expect(await loadSetupStep('u1')).toBe('card');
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
    expect(steps.setupStepNow('u1')).toBe('card');
    await writing;
    expect(await steps.loadSetupStep('u1')).toBe('card');
  });

  it('keeps a mark made while the first read is still going', async () => {
    const steps = fresh();
    const reading = steps.primeSetupSteps();
    await steps.markSetupOwed('u1');
    await reading;
    expect(steps.setupStepNow('u1')).toBe('card');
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
