/**
 * The lock-screen onboarding tracker (owner, 2026-12-13: "the same as bump but for mahi"): a sign-up
 * screen starts it, the pages after only move it on, each return to Mahi counts a fresh hour, and
 * the first post or a sign-out ends it. It never touches the tag Live Activity, nor the tag one it.
 *
 * The fake below stands in for expo-widgets' native side as it is written (LiveActivityFactory.swift,
 * LiveActivity.swift): every Mahi Live Activity is one kind of activity, told apart by the name its
 * factory gave it; a factory only lists its own name's, and an activity is updated or ended by id,
 * keeping its own name.
 */
type Running = { id: string; name: string; props: unknown; url?: string; stale?: number };
let mockRunning: Running[] = [];
let mockSeq = 0;
let mockFlag = true;
let mockHasWidgets = true;
let mockCantStart = false;
const mockStored: Record<string, string> = {};
const mockReport = jest.fn();

function mockHandle(id: string, name: string) {
  return {
    getId: () => id,
    update: jest.fn(async (props: unknown, staleDate?: Date) => {
      const a = mockRunning.find((x) => x.id === id);
      if (!a) throw new Error(`no activity ${id}`);
      a.name = name;
      a.props = props;
      a.stale = staleDate?.getTime();
    }),
    end: jest.fn(async () => {
      const i = mockRunning.findIndex((x) => x.id === id);
      if (i < 0) throw new Error(`no activity ${id}`);
      mockRunning.splice(i, 1);
    }),
  };
}
function mockFactory(name: string) {
  return {
    start: jest.fn((props: unknown, url?: string, staleDate?: Date) => {
      if (mockCantStart) throw new Error('Live Activities are off for this app');
      const id = `${name}-${++mockSeq}`;
      mockRunning.push({ id, name, props, url, stale: staleDate?.getTime() });
      return mockHandle(id, name);
    }),
    getInstances: jest.fn(() =>
      mockRunning.filter((a) => a.name === name).map((a) => mockHandle(a.id, name))
    ),
  };
}
const mockWidgets = {
  tagWidget: { updateTimeline: jest.fn() },
  tagActivity: mockFactory('MahiTagActivity'),
  onboardingActivity: mockFactory('MahiOnboardingActivity'),
  widgetsDirectory: null,
};

jest.mock('@/lib/widgetsModule', () => ({
  loadLiveTagWidgets: () => (mockHasWidgets ? mockWidgets : null),
}));
jest.mock('@/hooks/useFeatureFlag', () => ({
  isFlagOn: () => mockFlag,
  useFeatureFlag: () => mockFlag,
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStored[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStored[k] = v;
    }),
    removeItem: jest.fn(async (k: string) => {
      delete mockStored[k];
    }),
  },
}));
jest.mock('@/lib/sentry', () => ({ reportError: (...a: unknown[]) => mockReport(...a) }));
// The tag side (useLiveTag's syncLiveTag), for the test that the two stay apart.
const mockAuth: { user: { id: string } | null } = { user: { id: 'me' } };
const mockTags = {
  openTags: [] as Record<string, unknown>[],
  serverOffsetMs: 0,
  openTagsLoaded: true,
};
const mockProfile = { streak_current: 2, streak_highest: 5, has_posted_before: true };
jest.mock('@/store', () => ({
  useAuthStore: { getState: () => mockAuth, subscribe: () => () => {} },
  useTagStore: { getState: () => mockTags, subscribe: () => () => {} },
  useUserStore: { getState: () => ({ profile: mockProfile }), subscribe: () => () => {} },
}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' } }));

import {
  AFTER_SIGN_UP,
  ONBOARDING_CLOCK_MS,
  ONBOARDING_URL,
  onboardingActivityProps,
  type OnboardingActivityProps,
} from '../onboardingActivity';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const start = Date.UTC(2026, 11, 13, 9, 16);
const LOGO = 'file:///group/ExpoWidgets/mahi-logo.png';

let tracker: typeof import('../onboardingTracker');
let liveTag: typeof import('@/hooks/useLiveTag');
/** A fresh copy of the app's code, as after a restart; the phone's activities and storage stay. */
function launch() {
  jest.resetModules();
  tracker = require('../onboardingTracker');
  liveTag = require('@/hooks/useLiveTag');
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const onboarding = () => mockRunning.filter((a) => a.name === 'MahiOnboardingActivity');
const tags = () => mockRunning.filter((a) => a.name === 'MahiTagActivity');
const shown = () => onboarding()[0]?.props as OnboardingActivityProps | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(start);
  jest.clearAllMocks();
  mockRunning = [];
  mockFlag = true;
  mockHasWidgets = true;
  mockCantStart = false;
  for (const k of Object.keys(mockStored)) delete mockStored[k];
  mockAuth.user = { id: 'me' };
  mockTags.openTags = [];
  launch();
});
afterEach(() => jest.useRealTimers());

describe('starting the tracker', () => {
  it('a sign-up screen starts it: an hour to go, stale at 0:00, a tap only opens Mahi', () => {
    tracker.trackOnboarding('email', false);
    expect(mockWidgets.onboardingActivity.start).toHaveBeenCalledTimes(1);
    expect(mockWidgets.onboardingActivity.start).toHaveBeenCalledWith(
      onboardingActivityProps('email', false, start),
      ONBOARDING_URL,
      new Date(start + ONBOARDING_CLOCK_MS)
    );
    expect(tracker.ONBOARDING_URL).toBe(ONBOARDING_URL);
  });

  it('a page after sign-up never starts one (an account on a new phone sees the welcome cards again)', () => {
    for (const stage of AFTER_SIGN_UP) tracker.trackOnboarding(stage, false);
    expect(mockWidgets.onboardingActivity.start).not.toHaveBeenCalled();
    expect(onboarding()).toEqual([]);
  });

  it('moves a running one on and starts the hour again, never a second one', async () => {
    tracker.trackOnboarding('email', false);
    jest.setSystemTime(start + 10 * MIN);
    tracker.trackOnboarding('password');
    await settle();
    expect(mockWidgets.onboardingActivity.start).toHaveBeenCalledTimes(1);
    expect(onboarding()).toHaveLength(1);
    expect(shown()).toEqual(onboardingActivityProps('password', false, start + 10 * MIN));
    expect(onboarding()[0].stale).toBe(start + 10 * MIN + HOUR);
  });

  it('remembers Apple or Google from the last screen that said', async () => {
    tracker.trackOnboarding('name', true);
    tracker.trackOnboarding('welcome');
    await settle();
    expect(shown()).toEqual(onboardingActivityProps('welcome', true, start));
  });

  it('does nothing on a build without Live Activities, or with the switch off', () => {
    mockHasWidgets = false;
    tracker.trackOnboarding('email', false);
    mockHasWidgets = true;
    mockFlag = false;
    tracker.trackOnboarding('email', false);
    expect(mockWidgets.onboardingActivity.start).not.toHaveBeenCalled();
  });

  it('Live Activities turned off for Mahi in Settings: nothing shows, nothing breaks', () => {
    mockCantStart = true;
    expect(() => tracker.trackOnboarding('email', false)).not.toThrow();
    expect(onboarding()).toEqual([]);
    expect(mockReport).not.toHaveBeenCalled();
  });
});

describe('the hour', () => {
  it('each time Mahi comes back, the running one counts a fresh hour from then', async () => {
    tracker.trackOnboarding('goals', false);
    jest.setSystemTime(start + 25 * MIN);
    await tracker.resumeOnboarding();
    await settle();
    expect(shown()).toEqual(onboardingActivityProps('goals', false, start + 25 * MIN));
    expect(onboarding()[0].stale).toBe(start + 25 * MIN + HOUR);
  });

  it('after Mahi restarts it finds the running one again and moves it on: no duplicate', async () => {
    tracker.trackOnboarding('birthday', false);
    await settle();
    launch();
    jest.setSystemTime(start + 3 * HOUR);
    await tracker.resumeOnboarding();
    await settle();
    expect(shown()).toEqual(onboardingActivityProps('birthday', false, start + 3 * HOUR));
    tracker.trackOnboarding('number');
    await settle();
    expect(mockWidgets.onboardingActivity.start).toHaveBeenCalledTimes(1);
    expect(onboarding()).toHaveLength(1);
    expect(shown()).toEqual(onboardingActivityProps('number', false, start + 3 * HOUR));
  });

  it('nothing running at launch (swiped away, or iOS ended it): the saved step is forgotten', async () => {
    tracker.trackOnboarding('birthday', false);
    await settle();
    mockRunning = [];
    launch();
    await tracker.resumeOnboarding();
    await settle();
    expect(mockStored).toEqual({});
    tracker.trackOnboarding('welcome', false);
    expect(onboarding()).toEqual([]);
  });
});

describe('ending the tracker', () => {
  it('ends at once, forgets the step, and a page after sign-up then starts nothing', async () => {
    tracker.trackOnboarding('email', false);
    await settle();
    expect(Object.keys(mockStored)).toHaveLength(1);
    const [handle] = mockWidgets.onboardingActivity.getInstances();
    mockWidgets.onboardingActivity.getInstances.mockReturnValueOnce([handle]);
    tracker.endOnboarding();
    await settle();
    expect(handle.end).toHaveBeenCalledWith('immediate');
    expect(onboarding()).toEqual([]);
    expect(mockStored).toEqual({});
    tracker.trackOnboarding('welcome');
    expect(onboarding()).toEqual([]);
  });

  it('ends even with the switch off', async () => {
    tracker.trackOnboarding('email', false);
    mockFlag = false;
    tracker.endOnboarding();
    await settle();
    expect(onboarding()).toEqual([]);
  });
});

describe('the circle logo', () => {
  it('once saved, the running one shows it, and a new one starts with it', async () => {
    tracker.trackOnboarding('email', false);
    tracker.setOnboardingLogo(LOGO);
    await settle();
    expect(shown()?.logo).toBe(LOGO);
    tracker.endOnboarding();
    await settle();
    tracker.trackOnboarding('email', false);
    expect(shown()?.logo).toBe(LOGO);
  });

  it('until then, it is sent without one', () => {
    tracker.trackOnboarding('email', false);
    expect(shown()?.logo).toBeNull();
  });
});

describe('kept apart from the tag Live Activity', () => {
  const tag = (id: string, left: number) => ({
    challenge_id: id,
    username: 'sam',
    avatar_url: null,
    created_at: new Date(Date.now() - HOUR).toISOString(),
    expires_at: new Date(Date.now() + left).toISOString(),
  });

  it('the tag one starting, updating and ending never touches the onboarding one', async () => {
    tracker.trackOnboarding('goals', false);
    const before = JSON.stringify(shown());

    mockTags.openTags = [tag('a', 30 * HOUR)];
    liveTag.syncLiveTag(true);
    expect(tags()).toHaveLength(1);
    mockTags.openTags = [tag('a', 30 * HOUR), tag('b', 20 * HOUR)];
    liveTag.syncLiveTag(true);
    await settle();
    mockTags.openTags = [];
    liveTag.syncLiveTag(true);
    await settle();
    expect(tags()).toEqual([]);
    liveTag.syncLiveTag(false);
    mockAuth.user = null;
    liveTag.syncLiveTag(true);
    await settle();

    expect(onboarding()).toHaveLength(1);
    expect(JSON.stringify(shown())).toBe(before);
  });

  it('the onboarding one moving on and ending never touches the tag one', async () => {
    mockTags.openTags = [tag('a', 30 * HOUR)];
    liveTag.syncLiveTag(true);
    const before = JSON.stringify(tags()[0].props);

    tracker.trackOnboarding('email', false);
    tracker.trackOnboarding('password');
    await tracker.resumeOnboarding();
    tracker.setOnboardingLogo(LOGO);
    tracker.endOnboarding();
    await settle();

    expect(onboarding()).toEqual([]);
    expect(tags()).toHaveLength(1);
    expect(JSON.stringify(tags()[0].props)).toBe(before);
  });

  it('a stray second tracker is ended, and the tag one stays', async () => {
    mockTags.openTags = [tag('a', 30 * HOUR)];
    liveTag.syncLiveTag(true);
    tracker.trackOnboarding('email', false);
    mockWidgets.onboardingActivity.start(onboardingActivityProps('email', false, start));
    tracker.trackOnboarding('password');
    await settle();
    expect(onboarding()).toHaveLength(1);
    expect(tags()).toHaveLength(1);
  });
});
