/**
 * The lock-screen onboarding tracker (owner, 2026-12-13: "wire it up to track the users onboarding
 * process the same as bump but for mahi"): a Live Activity that starts with sign-up, shows how far
 * along you are, what's left, and a one-hour countdown that starts again each time Mahi is opened.
 * It ends with the first post, which opens the feed.
 *
 * This file is what it says and when (tested); `onboardingTracker.ts` starts, moves on and ends the
 * Live Activity; the layout is `MahiOnboardingActivity` in src/widgets/liveTagWidgets.tsx.
 */
import { signUpSteps, type SignUpStep } from './signUpSteps';

/** The pages after the account exists, in order (App.tsx), up to the first post. */
export const AFTER_SIGN_UP = ['welcome', 'privacy', 'notifications', 'firstPost'] as const;

export type OnboardingStage = SignUpStep | (typeof AFTER_SIGN_UP)[number];

/** One hour from the last time Mahi was opened, like Bump's. */
export const ONBOARDING_CLOCK_MS = 60 * 60 * 1000;

/** Every stage, in order. Apple and Google accounts have no email, password or code screens. */
export function onboardingStages(social: boolean): OnboardingStage[] {
  return [...signUpSteps(social), ...AFTER_SIGN_UP];
}

/**
 * Only a sign-up screen starts the tracker. The pages after only move a running one on, so someone
 * who already has an account (a new phone shows the welcome cards again) never gets one.
 */
export function startsOnboarding(stage: OnboardingStage): boolean {
  return !(AFTER_SIGN_UP as readonly string[]).includes(stage);
}

/** How full the bar is: the share of stages already done. */
export function onboardingProgress(stage: OnboardingStage, social: boolean): number {
  const stages = onboardingStages(social);
  return Math.max(0, stages.indexOf(stage)) / stages.length;
}

/** What's left, in one line (Bump: "You need to finish your onboarding to see your map."). */
export function onboardingLine(stage: OnboardingStage): string {
  if (stage === 'firstPost') {
    return 'Have you done your Mahi today? Post your first one to open your feed.';
  }
  return startsOnboarding(stage)
    ? 'You need to finish signing up to see your feed.'
    : 'You need to finish setting up to see your feed.';
}

/** What the Live Activity shows. Its colours and type come from the tracker (tokens). */
export interface OnboardingView {
  line: string;
  /** 0 to 1. */
  progress: number;
  /** When the countdown reaches 0:00, in ms. */
  endsAt: number;
}

export function onboardingView(stage: OnboardingStage, social: boolean, now: number): OnboardingView {
  return {
    line: onboardingLine(stage),
    progress: onboardingProgress(stage, social),
    endsAt: now + ONBOARDING_CLOCK_MS,
  };
}
