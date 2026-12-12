import {
  resolveFlag,
  flagDefaultOn,
  DEFAULT_OFF_FLAGS,
  FEATURE_FLAGS,
  type FeatureFlag,
} from '@/lib/featureFlags';

describe('resolveFlag — default-on feature-flag resolution', () => {
  describe('analytics disabled (no PostHog key configured)', () => {
    it('is always on, regardless of the raw flag value', () => {
      expect(resolveFlag(false, false)).toBe(true);
      expect(resolveFlag(true, false)).toBe(true);
      expect(resolveFlag(undefined, false)).toBe(true);
    });
  });

  describe('analytics enabled', () => {
    it('defaults on while flags are still loading (undefined)', () => {
      expect(resolveFlag(undefined, true)).toBe(true);
    });

    it('is on when the flag is explicitly true', () => {
      expect(resolveFlag(true, true)).toBe(true);
    });

    // The RED case: an off flag hides its feature. If this ever returns true,
    // the kill-switch is broken.
    it('is off when the flag is explicitly false (kill-switch case)', () => {
      expect(resolveFlag(false, true)).toBe(false);
    });
  });
});

describe('FEATURE_FLAGS registry', () => {
  it('has no duplicate keys', () => {
    expect(new Set(FEATURE_FLAGS).size).toBe(FEATURE_FLAGS.length);
  });

  it('uses kebab-case keys only', () => {
    for (const key of FEATURE_FLAGS) {
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });
});

// Owner, 2026-10-06: reports and hold to preview are standard for everyone, no switch.
it('reports and hold to preview have no switch', () => {
  expect(FEATURE_FLAGS).not.toContain('content-reports');
  expect(FEATURE_FLAGS).not.toContain('context-menu-preview');
});

// Owner, 2026-10-07: these were on at 100% since about 2026-10-01 and are now standard, no switch.
it('the twelve switches made standard on 2026-10-07 are gone', () => {
  const removed = [
    'account-delete',
    'auth-password-reset',
    'camera-pip-guide',
    'camera-pull-down',
    'comment-likes',
    'feed-lock-explainer',
    'invite-links',
    'nav-glass-rail',
    'nav-rail-morph',
    'notifications-core',
    'onboarding-welcome-cards',
    'tag-challenges',
    'tag-slots',
    'tags-invite-step',
  ];
  for (const key of removed) {
    expect(FEATURE_FLAGS as readonly string[]).not.toContain(key);
  }
});

// Owner, 2026-10-15: "1 and 2 remain on for everyone and can go now". These twenty were on for
// everyone and are now standard, no switch.
it('the twenty switches made standard on 2026-10-15 are gone', () => {
  const removed = [
    'contacts-finder',
    'emoji-keyboard',
    'message-reactions',
    'point-fly-in',
    'feed-develop',
    'tag-drain-ring',
    'answered-stamp',
    'camera-tab-badge',
    'miss-roll-down',
    'profile-points-card',
    'widget-tagger-photo',
    'app-clip',
    'share-to-mahi',
    'shutter-sound',
    'widget-background-refresh',
    'ios-sf-symbols',
    'private-accounts',
    'share-sheet',
    'profile-bio-and-counts',
    'account-delete-reasons',
  ];
  for (const key of removed) {
    expect(FEATURE_FLAGS as readonly string[]).not.toContain(key);
    expect(DEFAULT_OFF_FLAGS as readonly string[]).not.toContain(key);
  }
});

// The switches still in the code (twelve on 2026-10-15, late-posts and quiet-posts added 2026-11-11,
// social-invites, recent-searches, push-actions, profile-links and quick-actions 2026-12-12).
it('keeps exactly the remaining switches', () => {
  expect([...FEATURE_FLAGS].sort()).toEqual(
    [
      'auth-apple-signin',
      'auth-google-signin',
      'camera-tap-focus',
      'control-post-workout',
      'identity-verification',
      'late-posts',
      'live-activity',
      'native-short-sheets',
      'profile-links',
      'purchases',
      'push-actions',
      'push-core',
      'quick-actions',
      'quiet-posts',
      'recent-searches',
      'siri-shortcuts',
      'social-invites',
      'spotlight',
      'video-posts',
    ].sort()
  );
});

// Owner, 2026-12-12: "Stop switching things off — everything switched on." New features ship on.
// Only what the owner keeps off or what needs something not live yet stays off until PostHog says true.
const KEPT_OFF = [
  'identity-verification', // Didit account not set up
  'purchases', // RevenueCat account not set up
  'auth-google-signin', // owner, 2026-12-12: keep off
  'auth-apple-signin', // owner, 2026-12-12: keep off
  'late-posts', // on after the owner's database push (server rules must be live first)
  'quiet-posts', // on after the owner's database push (server rules must be live first)
];

describe('default-off flags', () => {
  it('only the switches the owner keeps off or that wait on the server default off', () => {
    expect([...DEFAULT_OFF_FLAGS].sort()).toEqual([...KEPT_OFF].sort());
  });

  it('every other switch reads as on while flags load', () => {
    for (const key of FEATURE_FLAGS) {
      expect(flagDefaultOn(key)).toBe(!KEPT_OFF.includes(key));
    }
  });

  it('switched on 2026-12-12: no longer off by default', () => {
    const on: FeatureFlag[] = [
      'push-core',
      'video-posts',
      'camera-tap-focus',
      'live-activity',
      'control-post-workout',
      'siri-shortcuts',
      'spotlight',
      'native-short-sheets',
      'social-invites',
      'recent-searches',
      'push-actions',
      'profile-links',
      'quick-actions',
    ];
    for (const key of on) expect(flagDefaultOn(key)).toBe(true);
  });

  it('a default-off switch stays off while flags load, with no PostHog key, and when false', () => {
    expect(resolveFlag(undefined, true, false)).toBe(false);
    expect(resolveFlag(true, false, false)).toBe(false);
    expect(resolveFlag(false, true, false)).toBe(false);
  });

  it('a default-off switch is on only when PostHog says true', () => {
    expect(resolveFlag(true, true, false)).toBe(true);
  });
});

// The native tab bar has no switch (owner, 2026-10-03): build 11 decides who gets it.
describe('nav-native-tabs', () => {
  it('is not a PostHog switch', () => {
    expect(FEATURE_FLAGS as readonly string[]).not.toContain('nav-native-tabs');
  });
});

// Owner, 2026-10-15: the feed as rows is removed for good; the full-screen feed is the only feed.
describe('feed-rows', () => {
  it('is not a PostHog switch', () => {
    expect(FEATURE_FLAGS as readonly string[]).not.toContain('feed-rows');
    expect(DEFAULT_OFF_FLAGS as readonly string[]).not.toContain('feed-rows');
  });
});

// Pinch to zoom ships to everyone with no switch (founder, 2026-10-05: "no posthog flag needed").
describe('pinch-zoom', () => {
  it('is not a PostHog switch', () => {
    expect(FEATURE_FLAGS as readonly string[]).not.toContain('pinch-zoom');
  });
});
