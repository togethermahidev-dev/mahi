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
