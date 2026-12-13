/**
 * Starts, moves on and ends the lock-screen onboarding tracker (what it shows:
 * onboardingActivity.ts). iPhone builds with expo-widgets only, while the switch `live-activity`
 * is on; elsewhere these do nothing.
 *
 * CONTRACT (2026-12-13): the sign-up screens call `trackOnboarding(step, social)` as each screen
 * opens; App.tsx calls it for the pages after sign-up; the first post (or a sign-out) calls
 * `endOnboarding()`. The bodies are filled in with the Live Activity.
 */
import type { OnboardingStage } from './onboardingActivity';

/**
 * A sign-up screen starts the tracker, or moves a running one on; a page after sign-up only moves a
 * running one on (`startsOnboarding`). `social` is remembered from the last call that gave it.
 */
export function trackOnboarding(stage: OnboardingStage, social?: boolean): void {
  void stage;
  void social;
}

/** Onboarding is over (the first post), or the account signed out: the tracker goes away. */
export function endOnboarding(): void {}
