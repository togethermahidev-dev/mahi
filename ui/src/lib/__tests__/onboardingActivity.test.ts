import {
  AFTER_SIGN_UP,
  ONBOARDING_CLOCK_MS,
  ONBOARDING_LOGO,
  ONBOARDING_URL,
  onboardingActivityProps,
  onboardingLine,
  onboardingLogoFile,
  onboardingPage,
  onboardingProgress,
  onboardingStages,
  onboardingView,
  startsOnboarding,
} from '../onboardingActivity';
import { signUpSteps } from '../signUpSteps';
import { isCameraLink, staleTaggerPhotos } from '../liveTag';
import { parseMahiLink } from '../mahiLinks';
import { parseInviteLink } from '../inviteLink';
import { parseAppAction } from '../appActions';
import { isShareLink } from '../sharedPhoto';
import { COLORS } from '@/constants/tokens';

// Owner, 2026-12-13: like Bump, a Live Activity follows sign-up and onboarding on the lock screen,
// with a one-hour countdown that starts again each time Mahi is opened.
describe('the onboarding tracker', () => {
  it('follows every sign-up screen, then the pages after it, up to the first post', () => {
    expect(onboardingStages(false)).toEqual([
      ...signUpSteps(false),
      'welcome',
      'privacy',
      'notifications',
      'firstPost',
    ]);
    expect(onboardingStages(true)).toEqual([...signUpSteps(true), ...AFTER_SIGN_UP]);
  });

  it('only a sign-up screen starts it; the pages after only move a running one on', () => {
    expect(startsOnboarding('email')).toBe(true);
    expect(startsOnboarding('name')).toBe(true);
    expect(startsOnboarding('accountable')).toBe(true);
    for (const stage of AFTER_SIGN_UP) expect(startsOnboarding(stage)).toBe(false);
  });

  it('fills the bar by the screens already done', () => {
    const stages = onboardingStages(false);
    expect(onboardingProgress('email', false)).toBe(0);
    expect(onboardingProgress('firstPost', false)).toBe((stages.length - 1) / stages.length);
    expect(onboardingProgress('name', true)).toBe(0);
    expect(onboardingProgress('welcome', true)).toBeGreaterThan(onboardingProgress('goals', true));
  });

  it('says what is left in plain words', () => {
    expect(onboardingLine('email')).toBe('You need to finish signing up to see your feed.');
    expect(onboardingLine('goals')).toBe('You need to finish signing up to see your feed.');
    expect(onboardingLine('privacy')).toBe('You need to finish setting up to see your feed.');
    expect(onboardingLine('firstPost')).toBe(
      'Have you done your Mahi today? Post your first one to open your feed.'
    );
  });

  it('counts down one hour from now', () => {
    expect(ONBOARDING_CLOCK_MS).toBe(60 * 60 * 1000);
    const now = Date.UTC(2026, 11, 13, 9, 16);
    expect(onboardingView('password', false, now)).toEqual({
      line: 'You need to finish signing up to see your feed.',
      progress: 1 / onboardingStages(false).length,
      endsAt: now + ONBOARDING_CLOCK_MS,
    });
  });
});

describe('what the onboarding Live Activity is sent', () => {
  const now = Date.UTC(2026, 11, 13, 9, 16);

  it('carries the line, how full the bar is and the hour, counted from now', () => {
    const p = onboardingActivityProps('birthday', false, now);
    expect(p).toMatchObject(onboardingView('birthday', false, now));
    expect(p.progress).toBe(onboardingProgress('birthday', false));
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
