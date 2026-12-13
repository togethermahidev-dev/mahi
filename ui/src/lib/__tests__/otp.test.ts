/**
 * The record of a sent sign-up code (src/lib/otp.ts) keeps only what the resend timer needs:
 * when the code went, and a one-way fingerprint of the email it went to. The email itself never
 * sits in plain phone storage, where it would outlive the sign-up and go into backups.
 */
import { emailHash, getOTPState, reusableSentAt, sendOTP } from '@/lib/otp';
import { CODE_TTL_MS } from '@/lib/otpCode';

const plain = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => plain.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      plain.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      plain.delete(k);
    }),
  },
}));
jest.mock('@/lib/env', () => ({ env: { supabaseUrl: 'https://x.supabase.co' } }));

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const MIN = 60 * 1000;

beforeEach(() => {
  plain.clear();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  (globalThis as { fetch?: unknown }).fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({}),
  }));
});

afterEach(() => jest.restoreAllMocks());

it('keeps no email on the phone once a code is sent: only when, and a fingerprint', async () => {
  await sendOTP('  Sam.Lee@Example.com ');
  const stored = [...plain.values()].join();
  expect(stored).not.toMatch(/sam|lee|example/i);
  expect(await getOTPState(NOW)).toEqual({
    emailHash: await emailHash('sam.lee@example.com'),
    sentAt: NOW,
  });
});

it('the fingerprint ignores case and spaces, as the code was sent', async () => {
  expect(await emailHash('  Jo@Example.com ')).toBe(await emailHash('jo@example.com'));
  expect(await emailHash('jo@example.com')).not.toBe(await emailHash('sam@example.com'));
  expect(await emailHash('jo@example.com')).toMatch(/^[0-9a-f]{64}$/);
});

it('reuses the code sent to the same email, and only that one', async () => {
  await sendOTP('sam@example.com');
  expect(await reusableSentAt('SAM@example.com ', NOW + MIN)).toBe(NOW);
  expect(await reusableSentAt('jo@example.com', NOW + MIN)).toBeNull();
});

it('deletes the record once its code has run out', async () => {
  await sendOTP('sam@example.com');
  expect(await reusableSentAt('sam@example.com', NOW + CODE_TTL_MS + 1)).toBeNull();
  expect(plain.size).toBe(0);
});

it('deletes an older record that holds the email itself, unread', async () => {
  plain.set('@mahi:otp_state', JSON.stringify({ email: 'sam@example.com', sentAt: NOW }));
  expect(await getOTPState(NOW)).toBeNull();
  expect(plain.size).toBe(0);
});

it('deletes a damaged record', async () => {
  plain.set('@mahi:otp_state', '{not json');
  expect(await getOTPState(NOW)).toBeNull();
  expect(plain.size).toBe(0);
});
