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
// social-invites, recent-searches and push-actions 2026-12-12).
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
      'purchases',
      'push-actions',
      'push-core',
      'quiet-posts',
      'recent-searches',
      'siri-shortcuts',
      'social-invites',
      'spotlight',
      'video-posts',
    ].sort()
  );
});

describe('default-off flags (video-posts)', () => {
  it('lists video-posts in the registry', () => {
    expect(FEATURE_FLAGS).toContain('video-posts');
  });

  it('only the push, video, build-11 and held-back build-13 flags default off', () => {
    expect(DEFAULT_OFF_FLAGS).toEqual([
      'push-core',
      'video-posts',
      'camera-tap-focus',
      'identity-verification',
      'purchases',
      'auth-google-signin',
      'auth-apple-signin',
      'live-activity',
      'control-post-workout',
      'siri-shortcuts',
      'spotlight',
      'native-short-sheets',
      'late-posts',
      'quiet-posts',
      'social-invites',
      'recent-searches',
      'push-actions',
    ]);
  });

  // Google sign-in is a placeholder button that does nothing yet: it must never show on the
  // first screen while flags load, nor on a build with no PostHog key.
  // Not released yet (2026-12-12): Snapchat and Instagram invite buttons never show by themselves.
  it('keeps social-invites off until switched on', () => {
    expect(flagDefaultOn('social-invites')).toBe(false);
  });

  it('keeps auth-google-signin off until switched on', () => {
    expect(FEATURE_FLAGS).toContain('auth-google-signin');
    expect(flagDefaultOn('auth-google-signin')).toBe(false);
  });

  // The full-screen notifications page must never flash up while flags load, or before push is
  // set up on the server: off until PostHog says true.
  it('lists push-core in the registry, off by default', () => {
    expect(FEATURE_FLAGS).toContain('push-core');
    expect(flagDefaultOn('push-core')).toBe(false);
  });

  // Tap to focus needs build 11's native focus; it must not switch on by itself while flags load.
  it('lists camera-tap-focus in the registry, off by default', () => {
    expect(FEATURE_FLAGS).toContain('camera-tap-focus');
    expect(flagDefaultOn('camera-tap-focus' as FeatureFlag)).toBe(false);
  });

  // Owner: off for everyone, and the app never asks for the microphone while it is off.
  // So it stays off until PostHog says true — while flags load and with no PostHog key.
  it('stays off while flags load, with no PostHog key, and when false', () => {
    expect(resolveFlag(undefined, true, false)).toBe(false);
    expect(resolveFlag(true, false, false)).toBe(false);
    expect(resolveFlag(false, true, false)).toBe(false);
  });

  it('is on only when PostHog says true', () => {
    expect(resolveFlag(true, true, false)).toBe(true);
  });

  // Since 2026-10-15 every switch left is held back: each reads as off until PostHog says true.
  it('flagDefaultOn reads every remaining switch as off by default', () => {
    for (const key of FEATURE_FLAGS) expect(flagDefaultOn(key)).toBe(false);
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

// Owner, 2026-10-08: not released yet. Off until PostHog says true — while flags load and with no
// PostHog key too — so none of them shows for a moment on cold start.
describe('build 13 features held back', () => {
  const HELD_BACK = [
    'auth-apple-signin',
    'live-activity',
    'control-post-workout',
    'siri-shortcuts',
    'spotlight',
  ];
  it('each is in the registry and off by default', () => {
    for (const key of HELD_BACK) {
      expect(FEATURE_FLAGS as readonly string[]).toContain(key);
      expect(flagDefaultOn(key as FeatureFlag)).toBe(false);
    }
  });
});
