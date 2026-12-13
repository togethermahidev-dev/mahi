import {
  AFTER_SIGN_UP,
  ONBOARDING_CLOCK_MS,
  onboardingLine,
  onboardingProgress,
  onboardingStages,
  onboardingView,
  startsOnboarding,
} from '../onboardingActivity';
import { signUpSteps } from '../signUpSteps';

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
