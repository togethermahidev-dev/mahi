/**
 * Starts, moves on and ends the lock-screen onboarding tracker (what it shows:
 * onboardingActivity.ts; its layout: `MahiOnboardingActivity` in src/widgets/liveTagWidgets.tsx).
 * iPhone builds with expo-widgets only, while the switch `live-activity` is on (it reads on before
 * the switches load, so the tracker starts on a first launch); elsewhere these do nothing. Works
 * signed out: the email sign-up runs before the account exists.
 *
 * The sign-up screens call `trackOnboarding(step, social)` as each screen opens.
 * useOnboardingActivity (mounted once in App.tsx) calls it for the page after sign-up that is open,
 * restarts the hour whenever Mahi opens, hands over the saved logo, and calls `endOnboarding()` on
 * the first post or a sign-out.
 *
 * Kept apart from the tag Live Activity: expo-widgets keeps every Live Activity of an app in one
 * kind and tells them apart by the name their factory gave them. This file only goes through
 * `onboardingActivity` (its own name), whose list holds only its own; an update or an end acts on
 * that one activity by its id. So nothing here can end or overwrite the tag one, and the tag code
 * (`tagActivity`) can't reach this one. Tested in src/lib/__tests__/onboardingTracker.test.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isFlagOn } from '@/hooks/useFeatureFlag';
import { reportError } from './sentry';
import { loadLiveTagWidgets, type LiveTagWidgetsModule } from './widgetsModule';
import {
  ONBOARDING_URL,
  onboardingActivityProps,
  startsOnboarding,
  type OnboardingStage,
} from './onboardingActivity';

/** A tap opens Mahi where the person left off (it only opens Mahi: no handler acts on it). */
export { ONBOARDING_URL };

/**
 * The step the tracker shows and whether it's an Apple or Google sign-up, kept on the phone while
 * a tracker runs, so a restarted Mahi can count a fresh hour on it. Nothing personal: a screen's
 * name and a yes or no. Removed when the tracker ends or is found gone.
 */
const SAVED_KEY = 'mahi.onboarding-tracker';

type Step = { stage: OnboardingStage; social: boolean };

/** What the running tracker shows, this session; null until known. */
let step: Step | null = null;
/** From the last call that said (Apple and Google sign-ups have no email screens). */
let social = false;
/** The circle logo's file, once the app has saved it. */
let logo: string | null = null;

type Running = ReturnType<LiveTagWidgetsModule['onboardingActivity']['getInstances']>[number];

/** The running tracker, if any. A stray second one (never expected) is ended. */
function running(widgets: LiveTagWidgetsModule): Running | null {
  let all: Running[] = [];
  try {
    all = widgets.onboardingActivity.getInstances();
  } catch {
    return null; // Older than iOS 16.2: no Live Activities.
  }
  for (const extra of all.slice(1)) void extra.end('immediate').catch(() => {});
  return all[0] ?? null;
}

function remember(next: Step | null) {
  step = next;
  const saved = next
    ? AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next))
    : AsyncStorage.removeItem(SAVED_KEY);
  saved.catch(() => {});
}

/** Sends `next` to the running tracker (a fresh hour from now), or starts one. */
function show(widgets: LiveTagWidgetsModule, current: Running | null, next: Step) {
  const props = onboardingActivityProps(next.stage, next.social, Date.now(), logo);
  const staleAt = new Date(props.endsAt);
  if (current) {
    void current
      .update(props, staleAt)
      .catch((err) =>
        reportError(err, { flow: 'signup', action: 'onboardingUpdate', level: 'warning' })
      );
    return;
  }
  try {
    widgets.onboardingActivity.start(props, ONBOARDING_URL, staleAt);
  } catch (err) {
    // Live Activities switched off for Mahi in Settings: nothing to show, nothing to report.
    console.log('[onboardingTracker] could not start', err);
  }
}

/**
 * A sign-up screen starts the tracker, or moves a running one on; a page after sign-up only moves a
 * running one on (`startsOnboarding`). Either way its hour starts again. `social` is remembered
 * from the last call that gave it.
 */
export function trackOnboarding(stage: OnboardingStage, social_?: boolean): void {
  if (social_ !== undefined) social = social_;
  const widgets = loadLiveTagWidgets();
  if (!widgets || !isFlagOn('live-activity')) return;
  const current = running(widgets);
  if (!current && !startsOnboarding(stage)) return;
  const next = { stage, social };
  remember(next);
  show(widgets, current, next);
}

/**
 * Mahi opened or came back: the running tracker counts a fresh hour from now. After a restart it
 * finds the running one again (its step was saved) instead of starting another; with none running
 * the saved step is forgotten.
 */
export async function resumeOnboarding(): Promise<void> {
  const widgets = loadLiveTagWidgets();
  if (!widgets) return;
  if (!step) {
    const saved = await AsyncStorage.getItem(SAVED_KEY).catch(() => null);
    if (!step && saved) {
      try {
        const parsed = JSON.parse(saved) as Step;
        if (parsed && typeof parsed.stage === 'string') {
          step = { stage: parsed.stage, social: parsed.social === true };
          social = step.social;
        }
      } catch {
        // Unreadable: forgotten below if nothing runs.
      }
    }
  }
  const current = running(widgets);
  if (!current) {
    if (step || (await AsyncStorage.getItem(SAVED_KEY).catch(() => null))) remember(null);
    return;
  }
  if (step && isFlagOn('live-activity')) show(widgets, current, step);
}

/** The circle logo is saved (a file URL): the running tracker shows it, and new ones start with it. */
export function setOnboardingLogo(file: string | null): void {
  if (file === logo) return;
  logo = file;
  const widgets = loadLiveTagWidgets();
  if (!widgets || !step || !isFlagOn('live-activity')) return;
  const current = running(widgets);
  if (!current) return;
  const props = onboardingActivityProps(step.stage, step.social, Date.now(), logo);
  void current
    .update(props, new Date(props.endsAt))
    .catch((err) =>
      reportError(err, { flow: 'signup', action: 'onboardingLogo', level: 'warning' })
    );
}

/** Onboarding is over (the first post), or the account signed out: the tracker goes away now. */
export function endOnboarding(): void {
  const widgets = loadLiveTagWidgets();
  if (!widgets) return;
  let all: Running[] = [];
  try {
    all = widgets.onboardingActivity.getInstances();
  } catch {
    all = [];
  }
  if (step || all.length > 0) remember(null);
  for (const current of all) {
    void current
      .end('immediate')
      .catch((err) =>
        reportError(err, { flow: 'signup', action: 'onboardingEnd', level: 'warning' })
      );
  }
}
