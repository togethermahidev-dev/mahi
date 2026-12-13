import AsyncStorage from '@react-native-async-storage/async-storage';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { env } from '@/lib/env';
import { CODE_TTL_MS, reusableCode } from '@/lib/otpCode';

const OTP_KEY = '@mahi:otp_state';
export const OTP_LENGTH = 6; // must match send-otp / verify-otp

const SUPABASE_URL = env.supabaseUrl;

/**
 * Minimal OTP state for client-side resend cooldown tracking.
 * The actual code is never stored on the client anymore — it's generated,
 * stored, and verified entirely server-side (send-otp / complete-signup).
 * The cooldown timestamp is not security-sensitive, so it stays local. The email is never kept
 * in plain storage (it would outlive the sign-up and go into backups): only a SHA-256
 * fingerprint, enough to tell whether a code went to the email typed now. Deleted on the first
 * read after the code has run out.
 */
export interface OTPState {
  /** SHA-256 (hex) of the lower-cased, trimmed email the code went to. */
  emailHash: string;
  sentAt: number; // Unix ms — used for resend cooldown only
}

/** The one-way fingerprint kept in place of the email (case and spaces ignored). */
export function emailHash(email: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, email.toLowerCase().trim());
}

/**
 * Send an OTP to the given email address.
 * The server generates the code, stores it securely, and emails it.
 * The client only tracks the send timestamp for cooldown purposes —
 * it never sees or stores the code.
 */
export async function sendOTP(email: string): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();

  // Call send-otp Edge Function — it generates the code server-side.
  const res = await fetch(`${SUPABASE_URL}/functions/v1/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normalizedEmail }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Object.assign(
      new Error((err as { error?: string }).error ?? 'Failed to send verification email.'),
      { status: res.status }
    );
  }

  // Store only the send timestamp and the email's fingerprint, for cooldown purposes.
  const state: OTPState = {
    emailHash: await emailHash(normalizedEmail),
    sentAt: Date.now(),
  };
  await AsyncStorage.setItem(OTP_KEY, JSON.stringify(state));
}

/**
 * Check a typed code on the server (verify-otp). Throws with the server's
 * message when the code is wrong or expired; 5 wrong tries spend the code.
 */
export async function verifyOTP(email: string, code: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.toLowerCase().trim(), code }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Object.assign(
      new Error((err as { error?: string }).error ?? 'Could not check the code.'),
      { status: res.status }
    );
  }
}

function parse(raw: string): OTPState | null {
  try {
    const v = JSON.parse(raw) as Partial<OTPState> | null;
    if (!v || typeof v.sentAt !== 'number' || typeof v.emailHash !== 'string') return null;
    return /^[0-9a-f]{64}$/.test(v.emailHash) ? { emailHash: v.emailHash, sentAt: v.sentAt } : null;
  } catch {
    return null;
  }
}

/**
 * Get the stored OTP state (for UI to show resend status). A record whose code has run out, a
 * damaged one, or an older one that held the email itself is deleted here, unread.
 */
export async function getOTPState(now: number = Date.now()): Promise<OTPState | null> {
  const raw = await AsyncStorage.getItem(OTP_KEY);
  if (!raw) return null;
  const state = parse(raw);
  if (!state || now - state.sentAt > CODE_TTL_MS) {
    await AsyncStorage.removeItem(OTP_KEY);
    return null;
  }
  return state;
}

/**
 * When the code sent to this email went, if it is still worth reusing (otpCode.reusableCode);
 * null when a new code is needed.
 */
export async function reusableSentAt(email: string, now: number): Promise<number | null> {
  const state = await getOTPState(now);
  if (!state) return null;
  return reusableCode(state, await emailHash(email), now) ? state.sentAt : null;
}

/**
 * Clear OTP state from AsyncStorage.
 */
export async function clearOTP(): Promise<void> {
  await AsyncStorage.removeItem(OTP_KEY);
}
