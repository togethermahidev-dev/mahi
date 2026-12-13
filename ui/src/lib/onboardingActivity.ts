/**
 * The lock-screen onboarding tracker (owner, 2026-12-13: "wire it up to track the users onboarding
 * process the same as bump but for mahi"): a Live Activity that starts with sign-up, shows how far
 * along you are, what's left, and a one-hour countdown that starts again each time Mahi is opened.
 * It ends with the first post, which opens the feed.
 *
 * This file is what it says and when (tested); `onboardingTracker.ts` starts, moves on and ends the
 * Live Activity; the layout is `MahiOnboardingActivity` in src/widgets/liveTagWidgets.tsx.
 */
import { COLORS, ICON_SIZE, SIZE, SPACE } from '@/constants/tokens';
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

export function onboardingView(
  stage: OnboardingStage,
  social: boolean,
  now: number
): OnboardingView {
  return {
    line: onboardingLine(stage),
    progress: onboardingProgress(stage, social),
    endsAt: now + ONBOARDING_CLOCK_MS,
  };
}

/**
 * A tap on the tracker opens Mahi where the person left off: no link handler acts on it, so it
 * only opens or brings Mahi forward and never changes anything.
 */
export const ONBOARDING_URL = 'mahi://onboarding';

/**
 * The Mahi circle logo on the lock screen and in the Dynamic Island (owner, 2026-12-13, from
 * Bump's island): the app saves a small copy of assets/adaptive-icon.png in expo-widgets' shared
 * folder once, as widgets can't read the app's own files. A new logo needs a new name here, or
 * phones keep the old copy.
 */
export const ONBOARDING_LOGO = { name: 'mahi-logo.png', px: SIZE.z96 };

export function onboardingLogoFile(dir: string): string {
  return `${dir.replace(/\/$/, '')}/${ONBOARDING_LOGO.name}`;
}

/**
 * Colours and sizes, from the tokens (the layout can't import them). Apple's own views and font
 * throughout (owner, 2026-12-13: "native drawn not reinvented"). The lock-screen card is white
 * with black words and a black bar, like Bump's; the Dynamic Island is always black, with white
 * words and Mahi blue only for its small hourglass.
 */
export interface OnboardingLook {
  bg: string;
  text: string;
  /** The bar's colour on the card. */
  bar: string;
  island: string;
  islandAccent: string;
  gap: number;
  pad: number;
  /** The circle logo: on the card, and the smaller one in the compact Dynamic Island. */
  logo: number;
  logoSmall: number;
  /** The hourglass beside the countdown on the card. */
  icon: number;
  /** Width of the countdown, so the hourglass sits beside it. */
  timerWidth: number;
}

export const ONBOARDING_LOOK: OnboardingLook = {
  bg: COLORS.white,
  text: COLORS.ink,
  bar: COLORS.ink,
  island: COLORS.white,
  islandAccent: COLORS.accent,
  gap: SPACE.s8,
  pad: SPACE.s16,
  logo: SIZE.z28,
  logoSmall: SIZE.z24,
  icon: ICON_SIZE.i16,
  timerWidth: SIZE.z64,
};

/** What the Live Activity is sent: the view, plus what its layout needs to draw it. */
export interface OnboardingActivityProps extends OnboardingView {
  /** When the countdown started (ms): now. */
  start: number;
  /** The saved circle logo (a file URL), or null: that spot stays empty until it is saved. */
  logo: string | null;
  look: OnboardingLook;
}

export function onboardingActivityProps(
  stage: OnboardingStage,
  social: boolean,
  now: number,
  logo: string | null = null
): OnboardingActivityProps {
  return { ...onboardingView(stage, social, now), start: now, logo, look: ONBOARDING_LOOK };
}

/**
 * The page after sign-up that is open (App.tsx), in order: the welcome cards, public or private,
 * notifications, then the camera for the first post. `ready`: signed in, the profile is in and
 * the intro has played. A page that settled early (nothing to ask) never jumps ahead of the ones
 * before it. Null once the first workout is posted, or while that isn't known yet.
 */
export function onboardingPage(s: {
  ready: boolean;
  welcomeSettled: boolean;
  privacySettled: boolean;
  pushSettled: boolean;
  postedBefore: boolean | null;
}): OnboardingStage | null {
  if (!s.ready) return null;
  if (!s.welcomeSettled) return 'welcome';
  if (!s.privacySettled) return 'privacy';
  if (!s.pushSettled) return 'notifications';
  return s.postedBefore === false ? 'firstPost' : null;
}
