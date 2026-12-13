/**
 * A half-finished sign-up reopens at the screen it was left on (owner, 2026-12-13: tapping the
 * lock-screen card or the Dynamic Island "opens the mahi app at the onboarding step they were
 * in"; also when Mahi is simply opened again).
 *
 * Kept only in the iPhone keychain / Android keystore (docs/security.md): readable only while the
 * phone is unlocked, on this device only, never in plain storage. Builds without expo-secure-store
 * keep nothing (the sign-up starts again). A plain-storage mark tells a fresh install apart: the
 * keychain survives deleting the app, so a saved sign-up without the mark is deleted unread.
 * Deleted when the account is made, when sign-up is closed, and once a day old.
 *
 * The password is kept with it because the account can't be made without it; the checked code
 * only counts while complete-signup still accepts it (30 minutes from the check). After that the
 * sign-up reopens on the password screen and, once a new code is checked, goes back to the screen
 * it was left on. Tested in src/lib/__tests__/signUpResume.test.ts.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reportError } from '@/lib/sentry';
import { signUpSteps, type SignUpStep } from '@/lib/signUpSteps';

/** A saved sign-up is kept for a day after its last change. */
export const SIGN_UP_KEEP_MS = 24 * 60 * 60 * 1000;
/** complete-signup accepts a code verify-otp passed in the last 30 minutes… */
const CODE_VALID_MS = 30 * 60 * 1000;
/** …so a resumed sign-up keeps the code only with at least 5 of them left to finish in. */
const CODE_FINISH_MS = 5 * 60 * 1000;

export interface SignUpForm {
  email: string;
  firstName: string;
  lastName: string;
  dobDD: string;
  dobMM: string;
  dobYYYY: string;
  contactNumber: string;
  username: string;
  displayName: string;
  fitnessGoals: string[];
}

export interface SavedSignUp {
  step: SignUpStep;
  /** An Apple or Google account (no email, password or code screens). */
  social: boolean;
  savedAt: number;
  form: SignUpForm;
  password: string;
  /** The code checked on the code screen, and when. */
  code: string;
  codeAt: number | null;
}

export interface ResumeAt {
  /** The screen to open. */
  step: SignUpStep;
  /** Where to go once a new code is checked, when the old one could no longer be used. */
  then: SignUpStep | null;
  /** Whether the saved checked code still counts. */
  keepCode: boolean;
}

/**
 * Where a saved sign-up reopens, or null to start again. `sentAt` is when the code waiting on the
 * code screen was sent, if it can still be used (otpCode.reusableCode).
 */
export function resumeAt(
  saved: SavedSignUp,
  social: boolean,
  now: number,
  sentAt: number | null
): ResumeAt | null {
  const steps = signUpSteps(social);
  if (saved.social !== social || !steps.includes(saved.step)) return null;
  if (now - saved.savedAt > SIGN_UP_KEEP_MS) return null;
  const at = { step: saved.step, then: null, keepCode: false };
  if (social || saved.step === 'email' || saved.step === 'password') return at;
  if (saved.step === 'code') return sentAt != null ? at : { ...at, step: 'password' };
  const codeWorks =
    saved.code !== '' &&
    saved.password !== '' &&
    saved.codeAt != null &&
    now - saved.codeAt < CODE_VALID_MS - CODE_FINISH_MS;
  return codeWorks ? { ...at, keepCode: true } : { ...at, step: 'password', then: saved.step };
}

// ─── The keychain ────────────────────────────────────────────────────────────

type SecureStore = typeof import('expo-secure-store');

const KEY = 'mahi.signup';
/** In plain storage (gone when the app is deleted); holds nothing but "saved". */
const MARK = '@mahi:signup_saved';

let secureStore: SecureStore | null | undefined;

// Builds 10–12 don't have expo-secure-store: required only once the native module is there.
function loadSecureStore(): SecureStore | null {
  if (secureStore === undefined) {
    try {
      secureStore =
        Platform.OS !== 'web' && requireOptionalNativeModule('ExpoSecureStore')
          ? // eslint-disable-next-line @typescript-eslint/no-require-imports
            (require('expo-secure-store') as SecureStore)
          : null;
    } catch {
      secureStore = null;
    }
  }
  return secureStore;
}

function options(s: SecureStore) {
  return { keychainAccessible: s.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
}

const text = (v: unknown): v is string => typeof v === 'string';

function parse(raw: string): SavedSignUp | null {
  try {
    const v = JSON.parse(raw) as Partial<SavedSignUp> | null;
    const f = v?.form as Partial<SignUpForm> | undefined;
    if (!v || !text(v.step) || typeof v.social !== 'boolean' || typeof v.savedAt !== 'number') {
      return null;
    }
    if (!text(v.password) || !text(v.code) || (v.codeAt !== null && typeof v.codeAt !== 'number')) {
      return null;
    }
    const fields = [
      f?.email,
      f?.firstName,
      f?.lastName,
      f?.dobDD,
      f?.dobMM,
      f?.dobYYYY,
      f?.contactNumber,
      f?.username,
      f?.displayName,
    ];
    if (!fields.every(text) || !Array.isArray(f?.fitnessGoals) || !f.fitnessGoals.every(text)) {
      return null;
    }
    return v as SavedSignUp;
  } catch {
    return null;
  }
}

/** Saves the sign-up as it stands (nothing on builds without the keychain). */
export async function saveSignUp(saved: SavedSignUp): Promise<void> {
  const s = loadSecureStore();
  if (!s) return;
  try {
    await s.setItemAsync(KEY, JSON.stringify(saved), options(s));
    await AsyncStorage.setItem(MARK, '1');
  } catch (e) {
    reportError(e, { flow: 'signup', action: 'saveProgress', level: 'warning' });
  }
}

/** The saved sign-up, or null (none, damaged, or left by a deleted copy of the app). */
export async function loadSignUp(): Promise<SavedSignUp | null> {
  const s = loadSecureStore();
  if (!s) return null;
  try {
    const raw = await s.getItemAsync(KEY, options(s));
    if (raw == null) return null;
    if ((await AsyncStorage.getItem(MARK)) == null) {
      await s.deleteItemAsync(KEY, options(s));
      return null;
    }
    return parse(raw);
  } catch (e) {
    reportError(e, { flow: 'signup', action: 'loadProgress', level: 'warning' });
    return null;
  }
}

/** Deletes the saved sign-up: the account is made, or sign-up was closed. */
export async function clearSignUp(): Promise<void> {
  const s = loadSecureStore();
  try {
    if (s) await s.deleteItemAsync(KEY, options(s));
    await AsyncStorage.removeItem(MARK);
  } catch (e) {
    reportError(e, { flow: 'signup', action: 'clearProgress', level: 'warning' });
  }
}

/** Whether an email sign-up was left half-way recently (the welcome screen reopens it). */
export async function hasSavedEmailSignUp(now: number): Promise<boolean> {
  const saved = await loadSignUp();
  return saved != null && !saved.social && now - saved.savedAt <= SIGN_UP_KEEP_MS;
}
