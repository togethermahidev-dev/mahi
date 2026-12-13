/**
 * The record of a sent sign-up code (src/lib/otp.ts) keeps only what the resend timer needs:
 * when the code went, and a one-way fingerprint of the email it went to. The email itself never
 * sits in plain phone storage, where it would outlive the sign-up and go into backups.
 */
import { emailHash, getOTPState, requestIdFor, reusableSentAt, sendOTP, verifyOTP } from '@/lib/otp';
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
const RID = '6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b';
const MIN = 60 * 1000;

beforeEach(() => {
  plain.clear();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  (globalThis as { fetch?: unknown }).fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ sent: true, request_id: RID }),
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
    purpose: 'signup',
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

// No password (owner, 2026-12-13): the emailed code is the way in for log-in too.
it('asks send-otp for a sign-up code, or a log-in code', async () => {
  const fetchMock = globalThis.fetch as jest.Mock;
  await sendOTP('sam@example.com');
  await sendOTP(' Sam@Example.com', 'login');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    'https://x.supabase.co/functions/v1/send-otp',
    'https://x.supabase.co/functions/v1/send-otp',
  ]);
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
    { email: 'sam@example.com', purpose: 'signup' },
    { email: 'sam@example.com', purpose: 'login' },
  ]);
});

it('never reuses a log-in code for sign-up, or the other way round', async () => {
  await sendOTP('sam@example.com', 'login');
  expect(await reusableSentAt('sam@example.com', NOW + MIN, 'login')).toBe(NOW);
  expect(await reusableSentAt('sam@example.com', NOW + MIN)).toBeNull();
  await sendOTP('sam@example.com');
  expect(await reusableSentAt('sam@example.com', NOW + MIN, 'signup')).toBe(NOW);
  expect(await reusableSentAt('sam@example.com', NOW + MIN, 'login')).toBeNull();
});

it('reads a record from before log-in codes as a sign-up code', async () => {
  plain.set(
    '@mahi:otp_state',
    JSON.stringify({ emailHash: await emailHash('sam@example.com'), sentAt: NOW })
  );
  expect(await reusableSentAt('sam@example.com', NOW + MIN)).toBe(NOW);
  expect(await reusableSentAt('sam@example.com', NOW + MIN, 'login')).toBeNull();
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

// Each code belongs to the request that asked for it (review 2026-12-13, H1): send-otp answers a
// request id, and checking the code sends it back. It is kept in memory only, never on the phone.
it('hands back the request id send-otp answers, and keeps it out of phone storage', async () => {
  expect(await sendOTP('Sam@example.com', 'login')).toEqual({ requestId: RID });
  expect([...plain.values()].join()).not.toContain(RID);
  expect(requestIdFor(' sam@EXAMPLE.com', 'login')).toBe(RID);
  expect(requestIdFor('sam@example.com', 'signup')).toBeNull();
  expect(requestIdFor('jo@example.com', 'login')).toBeNull();
});

it('checks a sign-up code with its request id: the one given, else the last one sent to that email', async () => {
  const fetchMock = globalThis.fetch as jest.Mock;
  await sendOTP('sam@example.com');
  await verifyOTP('Sam@example.com', '123456');
  await verifyOTP('sam@example.com', '123456', 'other-id');
  const bodies = fetchMock.mock.calls.slice(1).map(([, init]) => JSON.parse(init.body));
  expect(bodies).toEqual([
    { email: 'sam@example.com', code: '123456', request_id: RID },
    { email: 'sam@example.com', code: '123456', request_id: 'other-id' },
  ]);
});

it('never offers to reuse a log-in code whose request id this app run does not hold', async () => {
  (globalThis.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => ({ sent: true }) });
  await sendOTP('sam@example.com', 'login');
  expect(await reusableSentAt('sam@example.com', NOW + MIN, 'login')).toBeNull();
});
