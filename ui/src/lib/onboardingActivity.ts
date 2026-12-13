/**
 * The lock-screen onboarding tracker (owner, 2026-12-13: "wire it up to track the users onboarding
 * process the same as bump but for mahi"): a Live Activity that starts with sign-up, shows how far
 * along you are, what's left, and a one-hour countdown that starts again each time Mahi is opened.
 * It ends with the first post, which opens the feed.
 *
 * This file is what it says and when (tested); `onboardingTracker.ts` starts, moves on and ends the
 * Live Activity; the layout is `MahiOnboardingActivity` in src/widgets/liveTagWidgets.tsx.
 */
import { COLORS, ICON_SIZE, ONBOARDING_TRACKER as T, SIZE, SPACE } from '@/constants/tokens';
import type { SFSymbolName } from './sfSymbols';
import { signUpSteps, type SignUpStep } from './signUpSteps';

/**
 * The steps after the account exists, in order (App.tsx), up to the first post: the setup steps
 * (src/lib/setupSteps.ts: about you, card, permissions, share link, mates, accountable), then the welcome
 * cards, public or private, notifications and the camera.
 */
export const AFTER_SIGN_UP = [
  'about',
  'card',
  'permissions',
  'share',
  'mates',
  'accountable',
  'welcome',
  'privacy',
  'notifications',
  'firstPost',
] as const;

export type OnboardingStage = SignUpStep | (typeof AFTER_SIGN_UP)[number];

const isAfterSignUp = (stage: string) => (AFTER_SIGN_UP as readonly string[]).includes(stage);

/** One hour from the last time Mahi was opened, like Bump's. */
export const ONBOARDING_CLOCK_MS = 60 * 60 * 1000;

/** Every stage, in order. Apple and Google accounts have no email or code screens. */
export function onboardingStages(social: boolean): OnboardingStage[] {
  // A step that is both a sign-up screen and a setup step is listed once, as the setup step.
  return [...signUpSteps(social).filter((s) => !isAfterSignUp(s)), ...AFTER_SIGN_UP];
}

/**
 * Only a sign-up screen starts the tracker. The pages after only move a running one on, so someone
 * who already has an account (a new phone shows the welcome cards again) never gets one.
 */
export function startsOnboarding(stage: OnboardingStage): boolean {
  return !isAfterSignUp(stage);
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

/**
 * The lock-screen picture for a step (owner, 2026-12-13: on Bump's friends step the card becomes a
 * picture banner and the Dynamic Island's hourglass turns into a friends-plus). Mahi's own words;
 * the art is one of Apple's symbols, never copied art. `art`: that symbol's name.
 */
export interface OnboardingScene {
  headline: string;
  art: SFSymbolName;
}

const MATES_SCENE: OnboardingScene = { headline: 'Where are your mates?', art: 'person.3.fill' };
const PERMISSIONS_SCENE: OnboardingScene = {
  headline: 'Let your mates reach you',
  art: 'bell.badge.fill',
};

/** Each step's symbol (the island, and the card's corner) and picture; the rest: the hourglass. */
const STEP_LOOKS: Partial<
  Record<OnboardingStage, { symbol: SFSymbolName; scene: OnboardingScene }>
> = {
  about: {
    symbol: 'figure.strengthtraining.traditional',
    scene: { headline: 'Tell your mates how you train', art: 'figure.run' },
  },
  card: { symbol: 'qrcode', scene: { headline: 'Your Mahi card is waiting', art: 'qrcode' } },
  permissions: { symbol: 'bell.badge', scene: PERMISSIONS_SCENE },
  notifications: { symbol: 'bell.badge', scene: PERMISSIONS_SCENE },
  share: { symbol: 'person.badge.plus', scene: MATES_SCENE },
  mates: { symbol: 'person.badge.plus', scene: MATES_SCENE },
  accountable: {
    symbol: 'checkmark.seal',
    scene: { headline: 'Have you done your Mahi today?', art: 'figure.run' },
  },
  firstPost: {
    symbol: 'camera.fill',
    scene: { headline: 'Post your first Mahi', art: 'camera.fill' },
  },
};

/** The Apple symbol in the Dynamic Island (and on the plain card, beside the countdown). */
export function onboardingSymbol(stage: OnboardingStage): SFSymbolName {
  return STEP_LOOKS[stage]?.symbol ?? 'hourglass';
}

/** The step's picture banner, or null for the plain card (sign-up screens, welcome, privacy). */
export function onboardingScene(stage: OnboardingStage): OnboardingScene | null {
  return STEP_LOOKS[stage]?.scene ?? null;
}

/** What the Live Activity shows. Its colours and type come from the tracker (tokens). */
export interface OnboardingView {
  line: string;
  /** 0 to 1. */
  progress: number;
  /** When the countdown reaches 0:00, in ms. */
  endsAt: number;
  symbol: SFSymbolName;
  scene: OnboardingScene | null;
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
    symbol: onboardingSymbol(stage),
    scene: onboardingScene(stage),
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
  /** The picture banner: black, a Mahi-blue glow behind the art, white words, Mahi-blue art. */
  sceneBg: string;
  sceneGlow: string[];
  sceneText: string;
  sceneArt: string;
  /** The glow's middle (0 to 1 across and down the banner) and its reach, and the art's size. */
  glowCentre: { x: number; y: number };
  glowRadius: number;
  art: number;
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
  sceneBg: COLORS.black,
  sceneGlow: [COLORS.accentText, COLORS.black],
  sceneText: COLORS.white,
  sceneArt: COLORS.accent,
  glowCentre: T.glowCentre,
  glowRadius: T.glowRadius,
  art: T.art,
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
