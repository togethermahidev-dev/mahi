/**
 * The setup screens after the account is made, like Bump's (owner, 2026-12-13: "this exact
 * reverse engineered into mahis onboarding flow"): a bit about you (display name, phone number,
 * goals), the mates card, permissions, the share link,
 * "You might know them", then the accountable screen. src/onboarding/OnboardingFlow.tsx draws them.
 *
 * Owed only to an account just made on this phone (marked when the account is created), so a new
 * phone or a later sign-in never shows them. The screen someone is on is kept so a killed app,
 * or a tap on the lock-screen tracker, reopens there. Only the step name and the account id are
 * kept: nothing that expires or can be withdrawn.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const SETUP_STEPS = ['about', 'card', 'permissions', 'share', 'mates', 'accountable'] as const;

export type SetupStep = (typeof SETUP_STEPS)[number];

const KEY = '@mahi:setup';

type Saved = { userId: string; step: SetupStep };

/**
 * What is saved, as last read or written by this app run: undefined until `primeSetupSteps` has
 * read it, null when nothing is owed. Lets the app know at once, as an account opens.
 */
let known: Saved | null | undefined;

export function setupStepAfter(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? null;
}

function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === 'string' && (SETUP_STEPS as readonly string[]).includes(value);
}

function parse(raw: string | null): Saved | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { userId?: unknown; step?: unknown };
    return typeof saved.userId === 'string' && isSetupStep(saved.step)
      ? { userId: saved.userId, step: saved.step }
      : null;
  } catch {
    return null;
  }
}

/** The account was just made on this phone: its setup starts at the first screen. */
export async function markSetupOwed(userId: string): Promise<void> {
  known = { userId, step: SETUP_STEPS[0] };
  await AsyncStorage.setItem(KEY, JSON.stringify(known));
}

// A just-made account signing in right now (signInOwingSetup): reads wait until it is marked.
let signingIn: Promise<void> | null = null;

/**
 * Signs a just-made account in with its setup owed by the time the app first looks. An email
 * sign-up learns the account's id only from the sign-in itself, and App.tsx sees the session
 * before that call returns; so while it runs, `setupStepNow` answers the first screen for whoever
 * opens (only the new account can) and `loadSetupStep` waits, and the setup is marked for the
 * account it signed in as it returns. A failed sign-in marks nothing.
 */
export async function signInOwingSetup<T extends { userId: string }>(
  signIn: () => Promise<T>,
  /** The mark couldn't be saved: the sign-in still stands; the setup screens show this time only. */
  onMarkFailed: (e: unknown) => void = () => {}
): Promise<T> {
  let release = () => {};
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  signingIn = done;
  let userId: string | null = null;
  try {
    const result = await signIn();
    userId = result.userId;
    return result;
  } finally {
    try {
      if (userId) await markSetupOwed(userId).catch(onMarkFailed);
    } finally {
      if (signingIn === done) signingIn = null;
      release();
    }
  }
}

/**
 * The screen this account's setup is on, or null when none is owed. What this app run last read
 * or wrote comes first, so a mark that couldn't be saved still shows the setup this time.
 */
export async function loadSetupStep(userId: string): Promise<SetupStep | null> {
  if (signingIn) await signingIn;
  const saved = known !== undefined ? known : parse(await AsyncStorage.getItem(KEY));
  return saved?.userId === userId ? saved.step : null;
}

/**
 * Reads what is saved, once per app run (while the splash is up), so `setupStepNow` can answer at
 * once. A mark made while it reads wins over the older read. A failed read counts as nothing owed.
 */
export async function primeSetupSteps(): Promise<void> {
  if (known !== undefined) return;
  let saved: Saved | null = null;
  try {
    saved = parse(await AsyncStorage.getItem(KEY));
  } catch {
    saved = null;
  }
  if (known === undefined) known = saved;
}

/** The screen this account's setup is on (null: none owed), or undefined before the first read. */
export function setupStepNow(userId: string): SetupStep | null | undefined {
  if (signingIn) return SETUP_STEPS[0];
  if (known === undefined) return undefined;
  return known?.userId === userId ? known.step : null;
}

/** Moves an owed setup on. Does nothing for an account that owes none. */
export async function saveSetupStep(userId: string, step: SetupStep): Promise<void> {
  if ((await loadSetupStep(userId)) == null) return;
  known = { userId, step };
  await AsyncStorage.setItem(KEY, JSON.stringify(known));
}

export async function finishSetup(userId: string): Promise<void> {
  if ((await loadSetupStep(userId)) == null) return;
  known = null;
  await AsyncStorage.removeItem(KEY);
}
