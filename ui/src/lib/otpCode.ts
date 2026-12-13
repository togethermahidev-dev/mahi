// Kept apart from ./otp.ts (which touches storage and the network) so it stays pure and testable.
import type { OTPState } from './otp';

/** How long a code works — must match CODE_TTL_MS in supabase/functions/_shared/otp.ts. */
export const CODE_TTL_MS = 10 * 60 * 1000;
/** send-otp allows one code per email per minute, so Resend unlocks after this. */
export const RESEND_AFTER_MS = 60 * 1000;
/** A code with less than this left isn't worth reusing; send a fresh one instead. */
const REUSE_MIN_LEFT_MS = 60 * 1000;

/** What the one-time-code field holds: digits only, at most `length` of them. */
export function sanitiseOtp(raw: string, length: number): string {
  return raw.replace(/\D/g, '').slice(0, length);
}

/**
 * Which code box is the selected one (owner, 2026-10-12: the boxes "need to be highlighting which
 * one is selected"): the next empty box, or the last once the code is full; -1 (none) while the
 * field isn't selected.
 */
export function currentBox({
  typed,
  length,
  focused,
}: {
  /** How many digits are in. */
  typed: number;
  length: number;
  focused: boolean;
}): number {
  return focused ? Math.min(typed, length - 1) : -1;
}

/**
 * True when the code already sent to this email is still good, so going Back and pressing
 * Next again returns to the code screen instead of asking the server for another code
 * (which it refuses inside a minute, and which would cancel the code in the inbox). The email is
 * compared by its fingerprint (otp.ts emailHash): the record never holds the email itself.
 */
export function reusableCode(
  state: Pick<OTPState, 'emailHash' | 'sentAt'> | null,
  emailHash: string,
  now: number
): boolean {
  if (!state || state.emailHash !== emailHash) return false;
  return state.sentAt + CODE_TTL_MS - now >= REUSE_MIN_LEFT_MS;
}

/** The code screen's countdown and how long until Resend unlocks, from when the code was sent. */
export function codeTimes(
  sentAt: number,
  now: number
): { secondsLeft: number; resendInMs: number } {
  const age = now - sentAt;
  return {
    secondsLeft: Math.max(0, Math.round((CODE_TTL_MS - age) / 1000)),
    resendInMs: Math.max(0, RESEND_AFTER_MS - age),
  };
}

/**
 * The line under the code boxes while a new code can't be asked for yet, like Bump's ("You can ask
 * for a new code in 20 seconds"); null once it can (the link to send one shows instead).
 */
export function resendLine(resendInMs: number): string | null {
  if (resendInMs <= 0) return null;
  const seconds = Math.ceil(resendInMs / 1000);
  return `You can ask for a new code in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}
