/**
 * A half-finished sign-up reopens at the screen it was left on (owner, 2026-12-13: tapping the
 * lock-screen card or the Dynamic Island "opens the mahi app at the onboarding step they were
 * in"; also when Mahi is simply opened again).
 *
 * Kept only in the iPhone keychain / Android keystore (docs/security.md): readable only while the
 * phone is unlocked, on this device only, never in plain storage. Builds without expo-secure-store
 * keep nothing (the sign-up starts again). A plain-storage mark tells a fresh install apart: the
 * keychain survives deleting the app, so a saved sign-up without the mark is deleted unread.
 * Deleted as soon as the account is made, when sign-up is closed, once a day old (on the next read),
 * and when anyone signs in (an Apple or Google sign-up stays only for its own account, until its
 * profile exists).
 *
 * What is kept: the screen, the typed answers, and on the code screen (the last one) the code
 * verify-otp passed and when, while complete-signup still accepts it (30 minutes from the check),
 * so an account that couldn't be made (no connection, say) can be finished without a new email.
 * No password, ever: there is none (owner, 2026-12-13). The code screen reopens only while its
 * code still works; otherwise the email screen, where Next sends a new one. A sign-up saved by an
 * older version (which kept a password) is deleted unread. Tested in
 * src/lib/__tests__/signUpResume.test.ts.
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

/** The typed answers, as the sign-up form holds them. */
export interface SignUpForm {
  firstName: string;
  lastName: string;
  username: string;
  displayName: string;
  /** Whole years, as typed (two digits at most). */
  age: string;
  contactNumber: string;
  fitnessGoals: string[];
  email: string;
}

export interface SavedSignUp {
  step: SignUpStep;
  /** An Apple or Google account (no email or code screens)… */
  social: boolean;
  /** …and which one: an Apple or Google sign-up reopens only for that account. Null for email. */
  userId: string | null;
  savedAt: number;
  form: SignUpForm;
  /** The code verify-otp passed on the code screen, and when; '' and null until then. */
  code: string;
  codeAt: number | null;
  /** The request the code on the code screen was sent for (the server makes the account with it). */
  requestId?: string | null;
}

export interface ResumeAt {
  /** The screen to open. */
  step: SignUpStep;
  /** Whether the saved checked code still counts (the account can be made with it). */
  keepCode: boolean;
}

/** The checked code is on the code screen and complete-signup will still take it. */
function checkedCodeWorks(saved: SavedSignUp, now: number): boolean {
  return (
    !saved.social &&
    saved.step === 'code' &&
    saved.code !== '' &&
    saved.codeAt != null &&
    now - saved.codeAt < CODE_VALID_MS - CODE_FINISH_MS
  );
}

/** What is kept in the keychain: these fields only, and no checked code once it no longer counts. */
function keptPart(saved: SavedSignUp, now: number): SavedSignUp {
  const f = saved.form;
  const works = checkedCodeWorks(saved, now);
  return {
    step: saved.step,
    social: saved.social,
    userId: saved.userId,
    savedAt: saved.savedAt,
    form: {
      firstName: f.firstName,
      lastName: f.lastName,
      username: f.username,
      displayName: f.displayName,
      age: f.age,
      contactNumber: f.contactNumber,
      fitnessGoals: [...f.fitnessGoals],
      email: f.email,
    },
    code: works ? saved.code : '',
    codeAt: works ? saved.codeAt : null,
    ...(saved.requestId != null ? { requestId: saved.requestId } : {}),
  };
}

function sameEmail(a: string, b: string | null | undefined): boolean {
  const norm = (v: string) => v.toLowerCase().trim();
  return b != null && norm(a) !== '' && norm(a) === norm(b);
}

/**
 * Where a saved sign-up reopens, or null to start again. `userId`: the Apple or Google account the
 * sign-up is for (null for email). `sentAt` is when the code waiting on the code screen was sent,
 * if it can still be used (otp.reusableSentAt).
 */
export function resumeAt(
  saved: SavedSignUp,
  userId: string | null,
  now: number,
  sentAt: number | null,
  /** The signed-in account's email, when the profile screens are for an account that has none. */
  accountEmail: string | null = null
): ResumeAt | null {
  const social = userId != null;
  const steps = signUpSteps(social);
  // An email account whose profile was never saved: its own sign-up fills the profile screens.
  if (social && !saved.social && saved.userId == null && sameEmail(saved.form.email, accountEmail)) {
    if (now - saved.savedAt > SIGN_UP_KEEP_MS) return null;
    return { step: steps[0]!, keepCode: false };
  }
  if (saved.social !== social || saved.userId !== userId || !steps.includes(saved.step)) {
    return null;
  }
  if (now - saved.savedAt > SIGN_UP_KEEP_MS) return null;
  if (saved.step !== 'code') return { step: saved.step, keepCode: false };
  if (checkedCodeWorks(saved, now)) return { step: 'code', keepCode: true };
  return { step: sentAt != null ? 'code' : 'email', keepCode: false };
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
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    const f = v?.form as Partial<SignUpForm> | undefined;
    if (!v || !text(v.step) || typeof v.social !== 'boolean' || typeof v.savedAt !== 'number') {
      return null;
    }
    // Saved by the version that kept a password: deleted unread.
    if ('password' in v) return null;
    if (v.userId !== null && !text(v.userId)) return null;
    if (!text(v.code) || (v.codeAt !== null && typeof v.codeAt !== 'number')) return null;
    if (v.requestId != null && !text(v.requestId)) return null;
    const fields = [
      f?.firstName,
      f?.lastName,
      f?.username,
      f?.displayName,
      f?.age,
      f?.contactNumber,
      f?.email,
    ];
    if (!fields.every(text) || !Array.isArray(f?.fitnessGoals) || !f.fitnessGoals.every(text)) {
      return null;
    }
    return v as unknown as SavedSignUp;
  } catch {
    return null;
  }
}

/**
 * Saves the sign-up as it stands, the checked code only while it still counts (nothing on builds
 * without the keychain).
 */
export async function saveSignUp(saved: SavedSignUp): Promise<void> {
  const s = loadSecureStore();
  if (!s) return;
  try {
    await s.setItemAsync(KEY, JSON.stringify(keptPart(saved, saved.savedAt)), options(s));
    await AsyncStorage.setItem(MARK, '1');
  } catch (e) {
    reportError(e, { flow: 'signup', action: 'saveProgress', level: 'warning' });
  }
}

/**
 * The saved sign-up, or null (none, damaged, a day old, saved by an older version, or left by a
 * deleted copy of the app; all but the first are deleted here). A checked code that no longer
 * counts is deleted from it here too.
 */
export async function loadSignUp(now: number = Date.now()): Promise<SavedSignUp | null> {
  const s = loadSecureStore();
  if (!s) return null;
  try {
    const raw = await s.getItemAsync(KEY, options(s));
    if (raw == null) return null;
    const saved = (await AsyncStorage.getItem(MARK)) == null ? null : parse(raw);
    if (!saved || now - saved.savedAt > SIGN_UP_KEEP_MS) {
      await clearSignUp();
      return null;
    }
    const kept = keptPart(saved, now);
    if (kept.code !== saved.code) await s.setItemAsync(KEY, JSON.stringify(kept), options(s));
    return kept;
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

/**
 * Whether an email sign-up was left half-way in the last day with something typed (the welcome
 * screen reopens it).
 */
export async function hasSavedEmailSignUp(now: number): Promise<boolean> {
  const saved = await loadSignUp(now);
  if (saved == null || saved.social) return false;
  const f = saved.form;
  return [f.firstName, f.lastName, f.username, f.age, f.email].some((v) => v.trim() !== '');
}

/**
 * Someone is signed in: a sign-up stays only for its own account until that account's profile
 * exists (an Apple or Google one by its account id, an email one by its email, so the profile
 * screens can be filled from it should the profile be missing); otherwise it is deleted.
 */
export async function dropSavedSignUp(session: {
  userId: string;
  hasProfile: boolean;
  email?: string | null;
}): Promise<void> {
  const saved = await loadSignUp();
  if (!saved) return;
  const own = saved.social
    ? saved.userId === session.userId
    : saved.userId == null && sameEmail(saved.form.email, session.email);
  if (session.hasProfile || !own) await clearSignUp();
}
