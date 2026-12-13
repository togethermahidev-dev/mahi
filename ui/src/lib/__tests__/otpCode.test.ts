import {
  sanitiseOtp,
  reusableCode,
  codeTimes,
  currentBox,
  resendLine,
  CODE_TTL_MS,
  RESEND_AFTER_MS,
} from '../otpCode';

describe('sanitiseOtp', () => {
  it('keeps typed digits', () => {
    expect(sanitiseOtp('123', 6)).toBe('123');
  });

  it('drops spaces, dashes and letters from a pasted or autofilled code', () => {
    expect(sanitiseOtp('123 456', 6)).toBe('123456');
    expect(sanitiseOtp('123-456', 6)).toBe('123456');
    expect(sanitiseOtp('Code: 12a3456', 6)).toBe('123456');
  });

  it('never goes past the code length', () => {
    expect(sanitiseOtp('12345678', 6)).toBe('123456');
  });

  it('is empty for nothing', () => {
    expect(sanitiseOtp('', 6)).toBe('');
    expect(sanitiseOtp('abc', 6)).toBe('');
  });
});

describe('reusableCode', () => {
  const sentAt = 1_000_000;
  // The record holds a fingerprint of the email, never the email (src/lib/otp.ts emailHash).
  const state = { emailHash: 'hash-of-jo', sentAt };

  it('reuses the code just sent to the same email, so Back then Next does not ask again', () => {
    expect(reusableCode(state, 'hash-of-jo', sentAt + 30_000)).toBe(true);
  });

  it('sends a new code for a different email', () => {
    expect(reusableCode(state, 'hash-of-sam', sentAt + 30_000)).toBe(false);
  });

  it('sends a new code when nothing was sent', () => {
    expect(reusableCode(null, 'hash-of-jo', sentAt)).toBe(false);
  });

  it('sends a new code when less than a minute of the old one is left', () => {
    expect(reusableCode(state, 'hash-of-jo', sentAt + CODE_TTL_MS - 59_000)).toBe(false);
    expect(reusableCode(state, 'hash-of-jo', sentAt + CODE_TTL_MS + 1)).toBe(false);
  });
});

describe('codeTimes', () => {
  const sentAt = 1_000_000;

  it('counts down from the full life of a fresh code with resend locked', () => {
    expect(codeTimes(sentAt, sentAt)).toEqual({
      secondsLeft: CODE_TTL_MS / 1000,
      resendInMs: RESEND_AFTER_MS,
    });
  });

  it('picks up where a reused code is, not from the start', () => {
    expect(codeTimes(sentAt, sentAt + 30_000)).toEqual({
      secondsLeft: CODE_TTL_MS / 1000 - 30,
      resendInMs: RESEND_AFTER_MS - 30_000,
    });
  });

  it('unlocks resend after a minute and never goes below zero', () => {
    expect(codeTimes(sentAt, sentAt + CODE_TTL_MS + 5_000)).toEqual({
      secondsLeft: 0,
      resendInMs: 0,
    });
  });
});

// Owner, 2026-10-12: the boxes "need to be highlighting which one is selected".
describe('currentBox', () => {
  it('is the next empty box while the field is selected', () => {
    expect(currentBox({ typed: 0, length: 6, focused: true })).toBe(0);
    expect(currentBox({ typed: 3, length: 6, focused: true })).toBe(3);
  });

  it('stays on the last box once the code is full', () => {
    expect(currentBox({ typed: 6, length: 6, focused: true })).toBe(5);
  });

  it('is no box when the field is not selected', () => {
    expect(currentBox({ typed: 3, length: 6, focused: false })).toBe(-1);
  });
});

// Like Bump's: "You can ask for a new code in 20 seconds", then the link to send one.
describe('resendLine', () => {
  it('counts the whole seconds left until a new code can be asked for', () => {
    expect(resendLine(RESEND_AFTER_MS)).toBe('You can ask for a new code in 60 seconds');
    expect(resendLine(19_200)).toBe('You can ask for a new code in 20 seconds');
    expect(resendLine(900)).toBe('You can ask for a new code in 1 second');
  });

  it('says nothing once a new code can be asked for', () => {
    expect(resendLine(0)).toBeNull();
  });
});
