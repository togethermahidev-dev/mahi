/**
 * useOnboardingActivity — the lock-screen onboarding tracker's wiring, mounted once in App.tsx:
 * follows the page after sign-up that is open, counts a fresh hour each time Mahi opens, saves the
 * circle logo once for the Dynamic Island, and ends the tracker with the first post or a real
 * sign-out (never just because nobody is signed in: the email sign-up runs signed out).
 */
jest.mock('react', () => require('../../test/miniReact'));

const mockTracker = {
  trackOnboarding: jest.fn(),
  endOnboarding: jest.fn(),
  resumeOnboarding: jest.fn(async () => {}),
  setOnboardingLogo: jest.fn(),
};
jest.mock('@/lib/onboardingTracker', () => mockTracker);

let mockHasWidgets = true;
const mockDir = 'file:///group/ExpoWidgets/';
jest.mock('@/lib/widgetsModule', () => ({
  loadLiveTagWidgets: () => (mockHasWidgets ? { widgetsDirectory: mockDir } : null),
}));
let mockFlag = true;
jest.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => mockFlag }));

let mockForeground: (s: string) => void = () => {};
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_e: string, h: (s: string) => void) => {
      mockForeground = h;
      return { remove: () => {} };
    },
  },
}));

/** A store like zustand's: getState, and subscribe returning its own unsubscribe. */
function mockStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState: (next: T) => {
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
const mockAuthStore = mockStore<{ user: { id: string } | null }>({ user: null });
const mockUserStore = mockStore<{ profile: { has_posted_before?: boolean } | null }>({
  profile: null,
});
jest.mock('@/store', () => ({ useAuthStore: mockAuthStore, useUserStore: mockUserStore }));

let mockLogoThere = false;
const mockCopy = jest.fn(async () => {});
const mockResize = jest.fn(async () => ({ uri: 'file:///cache/small.png' }));
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async () => ({ exists: mockLogoThere })),
  copyAsync: (...a: unknown[]) => (mockCopy as (...x: unknown[]) => Promise<void>)(...a),
  deleteAsync: jest.fn(async () => {}),
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: (...a: unknown[]) =>
    (mockResize as (...x: unknown[]) => Promise<{ uri: string }>)(...a),
  SaveFormat: { PNG: 'png' },
}));
jest.mock('expo-asset', () => ({
  Asset: {
    fromModule: () => ({
      downloadAsync: async function (this: unknown) {
        return { localUri: 'file:///bundle/adaptive-icon.png', uri: 'asset' };
      },
    }),
  },
}));
jest.mock('../../../assets/adaptive-icon.png', () => 1);
const mockReport = jest.fn();
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => mockReport(...a) }));

import {
  ONBOARDING_LOGO,
  onboardingLogoFile,
  type OnboardingStage,
} from '@/lib/onboardingActivity';

type Mini = typeof import('@/test/miniReact');
let useOnboardingActivity: typeof import('../useOnboardingActivity').useOnboardingActivity;
/** The test React of the same copy of the modules as the hook (they are fresh for each test). */
let renderHook: Mini['renderHook'];
let act: Mini['act'];
let page: OnboardingStage | null = null;
let social = false;
const mounted: (() => void)[] = [];
const mount = () => {
  const hook = renderHook(() => useOnboardingActivity(page, social));
  mounted.push(hook.unmount);
  return hook;
};
afterEach(() => mounted.splice(0).forEach((unmount) => unmount()));

beforeEach(() => {
  jest.clearAllMocks();
  jest.resetModules();
  ({ useOnboardingActivity } = require('../useOnboardingActivity'));
  ({ renderHook, act } = require('@/test/miniReact') as Mini);
  mockHasWidgets = true;
  mockFlag = true;
  mockLogoThere = false;
  page = null;
  social = false;
  mockAuthStore.setState({ user: null });
  mockUserStore.setState({ profile: null });
});

describe('the page after sign-up', () => {
  it('moves the tracker on as each page opens, with how the account was made', () => {
    social = true;
    page = 'welcome';
    const { rerender } = mount();
    expect(mockTracker.trackOnboarding).toHaveBeenLastCalledWith('welcome', true);
    page = 'privacy';
    rerender();
    expect(mockTracker.trackOnboarding).toHaveBeenLastCalledWith('privacy', true);
    rerender();
    expect(mockTracker.trackOnboarding).toHaveBeenCalledTimes(2);
  });

  it('no page open: nothing to move on', () => {
    mount();
    expect(mockTracker.trackOnboarding).not.toHaveBeenCalled();
  });
});

describe('the hour', () => {
  it('starts again when Mahi opens, and each time it comes back', () => {
    mount();
    expect(mockTracker.resumeOnboarding).toHaveBeenCalledTimes(1);
    mockForeground('background');
    expect(mockTracker.resumeOnboarding).toHaveBeenCalledTimes(1);
    mockForeground('active');
    expect(mockTracker.resumeOnboarding).toHaveBeenCalledTimes(2);
  });
});

describe('ending it', () => {
  it('ends with the first post', () => {
    mockAuthStore.setState({ user: { id: 'me' } });
    mockUserStore.setState({ profile: { has_posted_before: false } });
    mount();
    expect(mockTracker.endOnboarding).not.toHaveBeenCalled();
    mockUserStore.setState({ profile: { has_posted_before: true } });
    expect(mockTracker.endOnboarding).toHaveBeenCalledTimes(1);
    mockUserStore.setState({ profile: { has_posted_before: true } });
    expect(mockTracker.endOnboarding).toHaveBeenCalledTimes(1);
  });

  it('ends when an account that was signed in signs out', () => {
    mockAuthStore.setState({ user: { id: 'me' } });
    mount();
    mockAuthStore.setState({ user: null });
    expect(mockTracker.endOnboarding).toHaveBeenCalledTimes(1);
  });

  it('never just because nobody is signed in: the email sign-up runs signed out', () => {
    mount();
    mockAuthStore.setState({ user: null });
    mockAuthStore.setState({ user: { id: 'new' } });
    expect(mockTracker.endOnboarding).not.toHaveBeenCalled();
  });

  it('ends when the switch reads off', () => {
    mockFlag = false;
    mount();
    expect(mockTracker.endOnboarding).toHaveBeenCalled();
  });
});

describe('the circle logo', () => {
  it('saves a small copy of the app’s logo in the shared folder once, then hands it over', async () => {
    const { unmount } = mount();
    await act(() => {});
    const file = onboardingLogoFile(mockDir);
    expect(mockResize).toHaveBeenCalledWith(
      'file:///bundle/adaptive-icon.png',
      [{ resize: { width: ONBOARDING_LOGO.px, height: ONBOARDING_LOGO.px } }],
      expect.objectContaining({ format: 'png' })
    );
    expect(mockCopy).toHaveBeenCalledWith({ from: 'file:///cache/small.png', to: file });
    expect(mockTracker.setOnboardingLogo).toHaveBeenCalledWith(file);
    unmount();
    mount();
    await act(() => {});
    expect(mockResize).toHaveBeenCalledTimes(1);
  });

  it('already saved (an earlier launch): hands it over without making it again', async () => {
    mockLogoThere = true;
    mount();
    await act(() => {});
    expect(mockResize).not.toHaveBeenCalled();
    expect(mockTracker.setOnboardingLogo).toHaveBeenCalledWith(onboardingLogoFile(mockDir));
  });
});

describe('builds without Live Activities', () => {
  it('does nothing at all', async () => {
    mockHasWidgets = false;
    page = 'welcome';
    mount();
    await act(() => {});
    expect(mockTracker.resumeOnboarding).not.toHaveBeenCalled();
    expect(mockResize).not.toHaveBeenCalled();
  });
});
