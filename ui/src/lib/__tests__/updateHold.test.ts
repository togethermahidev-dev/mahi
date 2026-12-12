import {
  canCoverAtLaunch,
  canShowUpdateNow,
  holdUpdate,
  holdWhile,
  resetUpdateHolds,
  setUpdateSpot,
} from '../updateHold';

const calm = { keyboardVisible: false, appActive: true };

beforeEach(() => resetUpdateHolds());

describe('canShowUpdateNow ("Update ready" only at a safe moment)', () => {
  it('shows in the app or on the welcome screen with nothing going on', () => {
    setUpdateSpot('app');
    expect(canShowUpdateNow(calm)).toBe(true);
    setUpdateSpot('welcome');
    expect(canShowUpdateNow(calm)).toBe(true);
  });
  it('never while starting, signing up, in onboarding or behind the store update screen', () => {
    for (const spot of ['starting', 'signup', 'onboarding', 'blocked'] as const) {
      setUpdateSpot(spot);
      expect(canShowUpdateNow(calm)).toBe(false);
    }
  });
  it('never with the keyboard up or the app in the background', () => {
    setUpdateSpot('app');
    expect(canShowUpdateNow({ ...calm, keyboardVisible: true })).toBe(false);
    expect(canShowUpdateNow({ ...calm, appActive: false })).toBe(false);
  });
  it('holds until released', () => {
    setUpdateSpot('app');
    const release = holdUpdate('save');
    expect(canShowUpdateNow(calm)).toBe(false);
    release();
    expect(canShowUpdateNow(calm)).toBe(true);
  });
  it('a hold with a time limit ends by itself, so a missed release never holds for good', () => {
    setUpdateSpot('app');
    holdUpdate('save', 1000, 0);
    expect(canShowUpdateNow({ ...calm, now: 999 })).toBe(false);
    expect(canShowUpdateNow({ ...calm, now: 1000 })).toBe(true);
  });
  it('holdWhile releases when the task ends, also when it fails', async () => {
    setUpdateSpot('app');
    let during = true;
    await holdWhile(async () => {
      during = canShowUpdateNow(calm);
    }, 'save', 60_000);
    expect(during).toBe(false);
    expect(canShowUpdateNow(calm)).toBe(true);
    await expect(
      holdWhile(() => Promise.reject(new Error('no signal')), 'save', 60_000)
    ).rejects.toThrow('no signal');
    expect(canShowUpdateNow(calm)).toBe(true);
  });
});

describe('canCoverAtLaunch (the full "Downloading update" screen)', () => {
  it('may cover while starting, in the app or on the welcome screen', () => {
    for (const spot of ['starting', 'app', 'welcome'] as const) {
      setUpdateSpot(spot);
      expect(canCoverAtLaunch({ inputFocused: false })).toBe(true);
    }
  });
  it('never over a text field in use', () => {
    setUpdateSpot('app');
    expect(canCoverAtLaunch({ inputFocused: true })).toBe(false);
  });
  it('never over a sign-up or onboarding step', () => {
    setUpdateSpot('signup');
    expect(canCoverAtLaunch({ inputFocused: false })).toBe(false);
    setUpdateSpot('onboarding');
    expect(canCoverAtLaunch({ inputFocused: false })).toBe(false);
  });
  it('never over an open sign-in sheet', () => {
    setUpdateSpot('welcome');
    const release = holdUpdate('signin');
    expect(canCoverAtLaunch({ inputFocused: false })).toBe(false);
    release();
    expect(canCoverAtLaunch({ inputFocused: false })).toBe(true);
  });
  it('never behind the store update screen', () => {
    setUpdateSpot('blocked');
    expect(canCoverAtLaunch({ inputFocused: false })).toBe(false);
  });
});
