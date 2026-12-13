/**
 * The setup screens after the account is made, like Bump's (owner, 2026-12-13: "this exact
 * reverse engineered into mahis onboarding flow"): the mates card, permissions, the share link,
 * "You might know them", then the accountable screen. src/onboarding/OnboardingFlow.tsx draws them.
 *
 * Owed only to an account just made on this phone (marked when the account is created), so a new
 * phone or a later sign-in never shows them. The screen someone is on is kept so a killed app,
 * or a tap on the lock-screen tracker, reopens there. Only the step name and the account id are
 * kept: nothing that expires or can be withdrawn.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const SETUP_STEPS = ['card', 'permissions', 'share', 'mates', 'accountable'] as const;

export type SetupStep = (typeof SETUP_STEPS)[number];

const KEY = '@mahi:setup';

export function setupStepAfter(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? null;
}

function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === 'string' && (SETUP_STEPS as readonly string[]).includes(value);
}

/** The account was just made on this phone: its setup starts at the first screen. */
export async function markSetupOwed(userId: string): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify({ userId, step: SETUP_STEPS[0] }));
}

/** The screen this account's setup is on, or null when none is owed. */
export async function loadSetupStep(userId: string): Promise<SetupStep | null> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { userId?: unknown; step?: unknown };
    return saved.userId === userId && isSetupStep(saved.step) ? saved.step : null;
  } catch {
    return null;
  }
}

/** Moves an owed setup on. Does nothing for an account that owes none. */
export async function saveSetupStep(userId: string, step: SetupStep): Promise<void> {
  if ((await loadSetupStep(userId)) == null) return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ userId, step }));
}

export async function finishSetup(userId: string): Promise<void> {
  if ((await loadSetupStep(userId)) == null) return;
  await AsyncStorage.removeItem(KEY);
}
