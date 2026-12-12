/**
 * Feature flag registry — the single source of truth for every PostHog flag key.
 *
 * Each key below exists in PostHog (EU project 130791). When you add a flag in
 * PostHog, add its key here so call sites stay typed and discoverable, then read
 * it with `useFeatureFlag(key)`.
 *
 * Keep this module free of native/SDK imports: the pure `resolveFlag` logic is
 * unit-tested under the node-only jest harness, which cannot load the
 * `posthog-react-native` native module.
 *
 * See docs/feature-flags.md for the rollout convention and key list.
 */

export const FEATURE_FLAGS = [
  // Kill-switches
  'camera-tap-focus', // tap the live camera to focus and expose there (build 11+, default OFF)

  // Tag loop (see docs/tag-loop-plan.md)
  'push-core', // the "Don't miss your tag 🔔" page and the feed's turn-on-notifications banner (default OFF; server keeps queueing when off)

  // Posts
  'video-posts', // each shot can be a photo or a video of up to 15 s; feed plays them (default OFF)

  // Dormant in build 11: native pieces are in the build, switched on later by OTA + flag
  'identity-verification', // Didit identity check (default OFF)
  'purchases', // RevenueCat in-app purchases and paywall (default OFF)

  // Build 13 native features held back (owner, 2026-10-08): off until the owner releases them.
  'live-activity', // (default OFF, not released yet) a mate's tag on the lock screen, Dynamic Island and home-screen widget
  'control-post-workout', // (default OFF, not released yet) Control Centre / lock screen "Post a workout" opens the camera (off: the control reads "Open Mahi" and just opens Mahi)
  'spotlight', // (default OFF, not released yet) Spotlight offers Post a workout, Your invites, Find friends in your contacts (off: the items are removed from the phone's index)
  'siri-shortcuts', // (default OFF, not released yet) "Post a workout in Mahi", "Open my invites in Mahi", "Find friends on Mahi" (off: they just open Mahi)

  // Sign-in
  'auth-apple-signin', // Sign in with Apple on the welcome screen; build 13+ iPhones only (default OFF, not released yet)
  'auth-google-signin', // Google sign-in on the welcome screen; build 14+ iPhones only (default OFF, not released yet)

  // Sheets (owner, 2026-10-10)
  'native-short-sheets', // Invite a friend opens as the phone's own short sheet on builds that have it (default OFF until seen on a phone)

  // Tag loop (owner, 2026-11-11)
  'late-posts', // after a missed tag the camera opens for one late post, which earns a point (default OFF, not released yet; off: the camera keeps waiting for a tag)
  'quiet-posts', // after 3 days with no tag the camera opens for one post, which earns a point (default OFF, not released yet; off: the camera keeps waiting for a tag)

  // Invites (2026-12-12)
  'social-invites', // Snapchat and Instagram buttons on the Invite a friend sheet open those apps' own screens (default OFF, not released yet; build 1.0.0+ for Instagram; off: no such buttons, both reachable through Share to…)
  // Search (owner, 2026-12-12)
  'recent-searches', // before you type, search shows the people you opened from search, newest first (default OFF, not released yet; off: the usual "Find friends" line)
  // Native pieces for build 15 (2026-12-12)
  'push-actions', // (default OFF, not released yet) buttons under a push: Open camera on a tag, Post a workout on a missed tag, View profile on a push about a person; each only opens a screen (off: the buttons are taken away)
] as const;

/** A known PostHog feature flag key. */
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

/**
 * Flags that are OFF unless PostHog explicitly says true — while flags load, with no PostHog
 * key, and when the key is missing. `push-core`: the full-screen notifications page must never
 * flash up while flags load, nor before push is set up on the server.
 * `video-posts`: the owner wants it off for everyone, and
 * with it off the app must never ask for the microphone, not even for a moment on cold start.
 * `camera-tap-focus`: needs build 11's native focus, so it waits to be switched on.
 * `identity-verification` and `purchases`: dormant until the owner sets up Didit / RevenueCat.
 * `auth-google-signin`: Google sign-in, not released yet (owner, 2026-10-15), and it needs the
 * owner's Supabase and Google settings first, so it never shows while flags load either.
 * Sign in with Apple, the lock-screen tracker and widget, the Control Centre button, Siri and
 * Spotlight: not released yet (owner, 2026-10-08), so none of
 * them shows for a moment on cold start.
 * `native-short-sheets`: off until seen on a phone.
 * `late-posts`, `quiet-posts`: not released yet (2026-11-11), and the server rules must be live first.
 * `social-invites`: not released yet (2026-12-12), and needs the 1.0.0 build.
 * `recent-searches`: not released yet (2026-12-12), and its server functions must be live first.
 * `push-actions`: not released yet (2026-12-12), and needs the build that registers the buttons.
 */
export const DEFAULT_OFF_FLAGS: readonly FeatureFlag[] = [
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
];

/** Whether a flag reads as on before PostHog has answered (true for all but DEFAULT_OFF_FLAGS). */
export function flagDefaultOn(flag: FeatureFlag): boolean {
  return !DEFAULT_OFF_FLAGS.includes(flag);
}

/**
 * Resolve a raw PostHog flag value to a boolean, default-on (or default-off when
 * `defaultOn` is false: then only an explicit `true` with analytics on turns it on).
 *
 * - `analyticsEnabled === false` (no PostHog key configured) → always `true`:
 *   the app behaves as "everything on" when analytics degrades gracefully,
 *   mirroring the optional-key handling in `src/lib/env.ts` / `src/lib/posthog.ts`.
 * - flag not yet loaded (`undefined`) → `true`: don't hide a feature during the
 *   brief window before PostHog returns flags on cold start.
 * - explicit `false` → `false`: an off flag hides its feature (the kill-switch).
 *   Note: once flags have loaded, the SDK also returns `false` for a key that doesn't exist in
 *   PostHog — create every new flag in PostHog (at 100%) before shipping the code that reads it.
 *
 * Pure and SDK-free so it can be unit-tested in isolation.
 */
export function resolveFlag(
  value: boolean | undefined,
  analyticsEnabled: boolean,
  defaultOn = true
): boolean {
  if (!defaultOn) return analyticsEnabled && value === true;
  if (!analyticsEnabled) return true;
  return value ?? true;
}
