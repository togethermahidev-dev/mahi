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
 * The password is kept with it only while the emailed code still counts, because the account
 * can't be made without both: the code waiting on the code screen (10 minutes from sending), or the
 * checked code while complete-signup still accepts it (30 minutes from the check). Never on the
 * email or password screen, where no code needs it yet. Once the code has run out, the stored
 * password and code are deleted on the next read, and the sign-up reopens on the password screen
 * with the field empty ("Show password" never shows one typed long ago); once a new code is
 * checked it goes back to the screen it was left on. Tested in
 * src/lib/__tests__/signUpResume.test.ts.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reportError } from '@/lib/sentry';
import { CODE_TTL_MS } from '@/lib/otpCode';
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
  /** An Apple or Google account (no email, password or code screens)… */
  social: boolean;
  /** …and which one: an Apple or Google sign-up reopens only for that account. Null for email. */
  userId: string | null;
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
  /** Whether the saved password goes back in its field (only while a code still counts). */
  keepPassword: boolean;
}

/**
 * Whether a saved password still has a code to go with it: the code waiting on the code screen
 * (sent before the sign-up was saved there, so gone 10 minutes after), or the checked code while
 * there is time left to finish. Never for Apple or Google, or on the email or password screen.
 */
export function passwordCounts(saved: SavedSignUp, now: number): boolean {
  if (saved.social || saved.step === 'email' || saved.step === 'password') return false;
  if (saved.step === 'code') return now - saved.savedAt < CODE_TTL_MS;
  return checkedCodeWorks(saved, now);
}

function checkedCodeWorks(saved: SavedSignUp, now: number): boolean {
  return (
    saved.code !== '' && saved.codeAt != null && now - saved.codeAt < CODE_VALID_MS - CODE_FINISH_MS
  );
}

/** What is kept in the keychain: no password or checked code once they no longer count. */
function keptPart(saved: SavedSignUp, now: number): SavedSignUp {
  if (passwordCounts(saved, now)) return saved;
  if (saved.password === '' && saved.code === '' && saved.codeAt === null) return saved;
  return { ...saved, password: '', code: '', codeAt: null };
}

/**
 * Where a saved sign-up reopens, or null to start again. `userId`: the Apple or Google account the
 * sign-up is for (null for email). `sentAt` is when the code waiting on the code screen was sent,
 * if it can still be used (otpCode.reusableCode).
 */
export function resumeAt(
  saved: SavedSignUp,
  userId: string | null,
  now: number,
  sentAt: number | null
): ResumeAt | null {
  const social = userId != null;
  const steps = signUpSteps(social);
  if (saved.social !== social || saved.userId !== userId || !steps.includes(saved.step)) {
    return null;
  }
  if (now - saved.savedAt > SIGN_UP_KEEP_MS) return null;
  const at = { step: saved.step, then: null, keepCode: false, keepPassword: false };
  if (social || saved.step === 'email' || saved.step === 'password') return at;
  if (saved.step === 'code') {
    return sentAt != null && saved.password !== ''
      ? { ...at, keepPassword: true }
      : { ...at, step: 'password' };
  }
  return saved.password !== '' && checkedCodeWorks(saved, now)
    ? { ...at, keepCode: true, keepPassword: true }
    : { ...at, step: 'password', then: saved.step };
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
    if (v.userId !== null && !text(v.userId)) return null;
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

/**
 * Saves the sign-up as it stands, the password only while a code still counts (nothing on builds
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
 * The saved sign-up, or null (none, damaged, a day old, or left by a deleted copy of the app; the
 * last three are deleted here). A password and code that no longer count are deleted from it here
 * too, so a password is never kept past its code.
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
    if (kept !== saved) await s.setItemAsync(KEY, JSON.stringify(kept), options(s));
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
 * Whether an email sign-up was left half-way in the last day, with an email typed (the welcome
 * screen reopens it).
 */
export async function hasSavedEmailSignUp(now: number): Promise<boolean> {
  const saved = await loadSignUp(now);
  return saved != null && !saved.social && saved.form.email.trim() !== '';
}

/**
 * Someone is signed in: an email sign-up has nothing left to reopen (its account was made, or
 * another account signed in), and an Apple or Google one stays only for its own account until its
 * profile exists.
 */
export async function dropSavedSignUp(session: {
  userId: string;
  hasProfile: boolean;
}): Promise<void> {
  const saved = await loadSignUp();
  if (!saved) return;
  if (session.hasProfile || !saved.social || saved.userId !== session.userId) await clearSignUp();
}
