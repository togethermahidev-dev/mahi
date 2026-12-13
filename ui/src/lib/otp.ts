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
  /** Which code it was: a log-in code is never reused for sign-up, or the other way round. */
  purpose: OtpPurpose;
}

/**
 * What a code is for (send-otp's `purpose`): making an account, or logging in to one. There is
 * no password (owner, 2026-12-13): the emailed code is the way in for both. The server sends a
 * log-in code only to an account's email, and answers the same either way.
 */
export type OtpPurpose = 'signup' | 'login';

/**
 * The request id send-otp answered for the last code this app run asked for (review 2026-12-13):
 * a code works only with the id of the request that asked for it, so nobody else can guess at or
 * use up the person's code. Kept in memory only, never on the phone: it is worth nothing once
 * the code runs out, and an app that restarts simply asks for a new code.
 */
let lastRequest: { email: string; purpose: OtpPurpose; requestId: string } | null = null;

/** The request id of the last code of this kind sent to this email in this app run, or null. */
export function requestIdFor(email: string, purpose: OtpPurpose): string | null {
  const e = email.toLowerCase().trim();
  return lastRequest && lastRequest.email === e && lastRequest.purpose === purpose
    ? lastRequest.requestId
    : null;
}

/** The one-way fingerprint kept in place of the email (case and spaces ignored). */
export function emailHash(email: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, email.toLowerCase().trim());
}

/**
 * Send an OTP to the given email address, for sign-up or for log-in.
 * The server generates the code, stores it securely, and emails it.
 * The client only tracks the send timestamp for cooldown purposes —
 * it never sees or stores the code.
 */
export async function sendOTP(
  email: string,
  purpose: OtpPurpose = 'signup'
): Promise<{ requestId: string | null }> {
  const normalizedEmail = email.toLowerCase().trim();

  // Call send-otp Edge Function — it generates the code server-side.
  const res = await fetch(`${SUPABASE_URL}/functions/v1/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normalizedEmail, purpose }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Object.assign(
      new Error((err as { error?: string }).error ?? 'Failed to send verification email.'),
      { status: res.status }
    );
  }

  const answer = (await res.json().catch(() => ({}))) as { request_id?: unknown };
  const requestId =
    typeof answer.request_id === 'string' && answer.request_id ? answer.request_id : null;
  lastRequest = requestId ? { email: normalizedEmail, purpose, requestId } : null;

  // Store only the send timestamp and the email's fingerprint, for cooldown purposes.
  const state: OTPState = {
    emailHash: await emailHash(normalizedEmail),
    sentAt: Date.now(),
    purpose,
  };
  await AsyncStorage.setItem(OTP_KEY, JSON.stringify(state));
  return { requestId };
}

/**
 * Check a typed sign-up code on the server (verify-otp), with its request id: the one given, else
 * the last one sent to this email. Throws with the server's message when the code is wrong or
 * expired; 5 wrong tries spend the code.
 */
export async function verifyOTP(
  email: string,
  code: string,
  requestId?: string | null
): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();
  const id = requestId ?? requestIdFor(normalizedEmail, 'signup');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normalizedEmail, code, ...(id ? { request_id: id } : {}) }),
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
    if (!/^[0-9a-f]{64}$/.test(v.emailHash)) return null;
    // A record from before log-in codes is a sign-up code.
    const purpose: OtpPurpose = v.purpose === 'login' ? 'login' : 'signup';
    return { emailHash: v.emailHash, sentAt: v.sentAt, purpose };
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
 * When the code of this kind sent to this email went, if it is still worth reusing
 * (otpCode.reusableCode); null when a new code is needed.
 */
export async function reusableSentAt(
  email: string,
  now: number,
  purpose: OtpPurpose = 'signup'
): Promise<number | null> {
  const state = await getOTPState(now);
  if (!state || state.purpose !== purpose) return null;
  // A log-in code can only be checked with its request id, which lives in memory only.
  if (purpose === 'login' && !requestIdFor(email, 'login')) return null;
  return reusableCode(state, await emailHash(email), now) ? state.sentAt : null;
}

/**
 * Clear OTP state from AsyncStorage.
 */
export async function clearOTP(): Promise<void> {
  await AsyncStorage.removeItem(OTP_KEY);
}
