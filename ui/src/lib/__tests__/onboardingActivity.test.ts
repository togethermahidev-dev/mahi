import {
  AFTER_SIGN_UP,
  ONBOARDING_CLOCK_MS,
  ONBOARDING_LOGO,
  ONBOARDING_URL,
  onboardingActivityProps,
  onboardingLine,
  onboardingLogoFile,
  onboardingPage,
  onboardingScene,
  onboardingSymbol,
  onboardingProgress,
  onboardingStages,
  onboardingView,
  startsOnboarding,
} from '../onboardingActivity';
import { signUpSteps } from '../signUpSteps';
import { SETUP_STEPS } from '../setupSteps';
import { isCameraLink, staleTaggerPhotos } from '../liveTag';
import { parseMahiLink } from '../mahiLinks';
import { parseInviteLink } from '../inviteLink';
import { parseAppAction } from '../appActions';
import { isShareLink } from '../sharedPhoto';
import { COLORS } from '@/constants/tokens';

// Owner, 2026-12-13: like Bump, a Live Activity follows sign-up and onboarding on the lock screen,
// with a one-hour countdown that starts again each time Mahi is opened.
describe('the onboarding tracker', () => {
  it('follows every sign-up screen, the setup steps, then the pages after them, up to the first post', () => {
    const signUp = (social: boolean) =>
      signUpSteps(social).filter((s) => !(SETUP_STEPS as readonly string[]).includes(s));
    expect(onboardingStages(false)).toEqual([
      ...signUp(false),
      ...SETUP_STEPS,
      'welcome',
      'privacy',
      'notifications',
      'firstPost',
    ]);
    expect(onboardingStages(true)).toEqual([...signUp(true), ...AFTER_SIGN_UP]);
  });

  it('lists every step once, even one that is both a sign-up screen and a setup step', () => {
    for (const social of [false, true]) {
      const stages = onboardingStages(social);
      expect(new Set(stages).size).toBe(stages.length);
    }
  });

  it('only a sign-up screen starts it; the setup steps and pages after only move a running one on', () => {
    expect(startsOnboarding('email')).toBe(true);
    expect(startsOnboarding('name')).toBe(true);
    expect(startsOnboarding('code')).toBe(true);
    for (const stage of AFTER_SIGN_UP) expect(startsOnboarding(stage)).toBe(false);
    for (const stage of SETUP_STEPS) expect(startsOnboarding(stage)).toBe(false);
  });

  it('fills the bar by the screens already done', () => {
    const stages = onboardingStages(false);
    expect(onboardingProgress('name', false)).toBe(0);
    expect(onboardingProgress('firstPost', false)).toBe((stages.length - 1) / stages.length);
    expect(onboardingProgress('name', true)).toBe(0);
    expect(onboardingProgress('welcome', true)).toBeGreaterThan(onboardingProgress('age', true));
  });

  it('says what is left in plain words', () => {
    expect(onboardingLine('email')).toBe('You need to finish signing up to see your feed.');
    expect(onboardingLine('age')).toBe('You need to finish signing up to see your feed.');
    expect(onboardingLine('privacy')).toBe('You need to finish setting up to see your feed.');
    expect(onboardingLine('firstPost')).toBe(
      'Have you done your Mahi today? Post your first one to open your feed.'
    );
  });

  it('counts down one hour from now', () => {
    expect(ONBOARDING_CLOCK_MS).toBe(60 * 60 * 1000);
    const now = Date.UTC(2026, 11, 13, 9, 16);
    expect(onboardingView('username', false, now)).toEqual({
      line: 'You need to finish signing up to see your feed.',
      progress: 1 / onboardingStages(false).length,
      endsAt: now + ONBOARDING_CLOCK_MS,
      symbol: 'hourglass',
      scene: null,
    });
  });
});

describe('what the onboarding Live Activity is sent', () => {
  const now = Date.UTC(2026, 11, 13, 9, 16);

  it('carries the line, how full the bar is and the hour, counted from now', () => {
    const p = onboardingActivityProps('age', false, now);
    expect(p).toMatchObject(onboardingView('age', false, now));
    expect(p.progress).toBe(onboardingProgress('age', false));
    expect(p.start).toBe(now);
    expect(p.endsAt - p.start).toBe(ONBOARDING_CLOCK_MS);
  });

  it('carries the circle logo file once it is saved, else nothing', () => {
    expect(onboardingActivityProps('email', false, now).logo).toBeNull();
    const file = onboardingLogoFile('file:///group/ExpoWidgets/');
    expect(file).toBe(`file:///group/ExpoWidgets/${ONBOARDING_LOGO.name}`);
    expect(onboardingLogoFile('file:///group/ExpoWidgets')).toBe(file);
    expect(onboardingActivityProps('email', false, now, file).logo).toBe(file);
    // Never a tagger's photo name: the tag widget's clean-up deletes those.
    expect(staleTaggerPhotos([ONBOARDING_LOGO.name], [])).toEqual([]);
  });

  it('is white and black like Bump, with Mahi blue only in the Dynamic Island', () => {
    const { look } = onboardingActivityProps('email', false, now);
    expect(look.bg).toBe(COLORS.white);
    expect([look.text, look.bar]).toEqual([COLORS.ink, COLORS.ink]);
    expect([look.island, look.islandAccent]).toEqual([COLORS.white, COLORS.accent]);
  });

  it('a tap only opens Mahi: the link is none of the links that open a page or act', () => {
    expect(ONBOARDING_URL).toMatch(/^mahi:\/\//);
    expect(isCameraLink(ONBOARDING_URL)).toBe(false);
    expect(parseMahiLink(ONBOARDING_URL)).toBeNull();
    expect(parseInviteLink(ONBOARDING_URL)).toBeNull();
    expect(parseAppAction(ONBOARDING_URL)).toBeNull();
    expect(isShareLink(ONBOARDING_URL)).toBe(false);
  });
});

// Owner, 2026-12-13: like Bump's, the lock-screen picture and the Dynamic Island's symbol change with
// the step (on Bump's friends step the hourglass turns into a friends-plus and the card becomes a
// picture banner). Mahi's own words and Apple's own symbols, no copied art.
describe('what the tracker shows at each step', () => {
  const now = Date.UTC(2026, 11, 13, 9, 16);

  it('sign-up screens: the hourglass and the plain card, as before', () => {
    for (const stage of signUpSteps(false).filter(
      (s) => !(SETUP_STEPS as readonly string[]).includes(s)
    )) {
      expect(onboardingSymbol(stage)).toBe('hourglass');
      expect(onboardingScene(stage)).toBeNull();
    }
  });

  it('the share link and You might know them: a person-plus in the island and Where are your mates?', () => {
    for (const stage of ['share', 'mates'] as const) {
      expect(onboardingSymbol(stage)).toBe('person.badge.plus');
      expect(onboardingScene(stage)).toEqual({
        headline: 'Where are your mates?',
        art: 'person.3.fill',
      });
    }
  });

  it('every setup step and the first post has its own picture, in sentence case, never the hourglass', () => {
    for (const stage of [...SETUP_STEPS, 'firstPost'] as const) {
      const scene = onboardingScene(stage);
      expect(scene).not.toBeNull();
      expect(onboardingSymbol(stage)).not.toBe('hourglass');
      expect(scene!.headline).not.toBe(scene!.headline.toUpperCase());
      expect(scene!.headline[0]).toBe(scene!.headline[0]!.toUpperCase());
    }
    expect(onboardingSymbol('card')).toBe('qrcode');
    expect(onboardingSymbol('about')).toBe('figure.strengthtraining.traditional');
    expect(onboardingScene('about')).toEqual({
      headline: 'Tell your mates how you train',
      art: 'figure.run',
    });
    expect(onboardingSymbol('permissions')).toBe('bell.badge');
    expect(onboardingSymbol('firstPost')).toBe('camera.fill');
    expect(onboardingScene('accountable')?.headline).toBe('Have you done your Mahi today?');
  });

  it('the old pages after setup keep the plain card; notifications looks like the permissions step', () => {
    expect(onboardingScene('welcome')).toBeNull();
    expect(onboardingScene('privacy')).toBeNull();
    expect(onboardingSymbol('notifications')).toBe(onboardingSymbol('permissions'));
    expect(onboardingScene('notifications')).toEqual(onboardingScene('permissions'));
  });

  it('is sent with the step’s symbol and picture', () => {
    const plain = onboardingActivityProps('email', false, now);
    expect([plain.symbol, plain.scene]).toEqual(['hourglass', null]);
    const mates = onboardingActivityProps('mates', false, now);
    expect(mates.symbol).toBe('person.badge.plus');
    expect(mates.scene).toEqual(onboardingScene('mates'));
  });

  it('the picture banner is black with a Mahi-blue glow, white words and Mahi-blue art', () => {
    const { look } = onboardingActivityProps('mates', false, now);
    expect(look.sceneBg).toBe(COLORS.black);
    expect(look.sceneGlow).toEqual([COLORS.accentText, COLORS.black]);
    expect(look.sceneText).toBe(COLORS.white);
    expect(look.sceneArt).toBe(COLORS.accent);
  });
});

describe('which page after sign-up the tracker follows', () => {
  const page = (over: Partial<Parameters<typeof onboardingPage>[0]> = {}) =>
    onboardingPage({
      ready: true,
      welcomeSettled: false,
      privacySettled: false,
      pushSettled: false,
      postedBefore: false,
      ...over,
    });

  it('goes welcome cards, public or private, notifications, then the first post', () => {
    expect(page()).toBe('welcome');
    expect(page({ welcomeSettled: true })).toBe('privacy');
    expect(page({ welcomeSettled: true, privacySettled: true })).toBe('notifications');
    expect(page({ welcomeSettled: true, privacySettled: true, pushSettled: true })).toBe(
      'firstPost'
    );
  });

  it('a page settled early (no choice needed) never jumps ahead of the welcome cards', () => {
    expect(page({ privacySettled: true, pushSettled: true })).toBe('welcome');
  });

  it('none before the app is on screen, and none once the first workout is posted', () => {
    expect(page({ ready: false })).toBeNull();
    const all = { welcomeSettled: true, privacySettled: true, pushSettled: true };
    expect(page({ ...all, postedBefore: true })).toBeNull();
    expect(page({ ...all, postedBefore: null })).toBeNull();
  });
});
