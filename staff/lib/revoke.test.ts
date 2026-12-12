// Run: pnpm --filter ./staff test (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endSession } from './revoke.ts';

const URL = 'https://example.supabase.co';
const KEY = 'anon-key';

// A token whose only claim that matters here is when it ends.
function token(expSeconds: number): string {
  const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  return `${part({ alg: 'none' })}.${part({ exp: expSeconds })}.sig`;
}
const NOW = 1_000_000;
const live = token(NOW + 3600);
const expired = token(NOW - 60);

type Call = { url: string; auth: string | null; body: string | null };
function fakeAuth(respond: (url: string, auth: string | null) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const auth = headers.get('authorization');
    calls.push({ url, auth, body: typeof init?.body === 'string' ? init.body : null });
    const { status, body } = respond(url, auth);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { calls, fetchFn: fetchFn as typeof fetch };
}

const isLogout = (c: Call) => c.url.includes('/auth/v1/logout');
const isRefresh = (c: Call) => c.url.includes('/auth/v1/token?grant_type=refresh_token');

test('a live access token is revoked straight away, without using the refresh token', async () => {
  const { calls, fetchFn } = fakeAuth(() => ({ status: 204 }));
  const ok = await endSession({ access: live, refresh: 'rt-1' }, { url: URL, key: KEY, fetch: fetchFn, nowSeconds: NOW });
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.ok(isLogout(calls[0]));
  assert.equal(calls[0].auth, `Bearer ${live}`);
});

test('an expired access token: the refresh token is swapped for a new pair, then that session is revoked', async () => {
  const { calls, fetchFn } = fakeAuth((url) =>
    url.includes('grant_type=refresh_token') ? { status: 200, body: { access_token: 'fresh-at', refresh_token: 'rt-2' } } : { status: 204 },
  );
  const ok = await endSession({ access: expired, refresh: 'rt-1' }, { url: URL, key: KEY, fetch: fetchFn, nowSeconds: NOW });
  assert.equal(ok, true);
  assert.equal(calls.length, 2);
  assert.ok(isRefresh(calls[0]));
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), { refresh_token: 'rt-1' });
  assert.ok(isLogout(calls[1]));
  assert.equal(calls[1].auth, 'Bearer fresh-at');
});

test('no access token at all still revokes through the refresh token', async () => {
  const { calls, fetchFn } = fakeAuth((url) =>
    url.includes('grant_type=refresh_token') ? { status: 200, body: { access_token: 'fresh-at', refresh_token: 'rt-2' } } : { status: 204 },
  );
  assert.equal(await endSession({ refresh: 'rt-1' }, { url: URL, key: KEY, fetch: fetchFn, nowSeconds: NOW }), true);
  assert.equal(calls.at(-1)?.auth, 'Bearer fresh-at');
});

test('a logout refused with 401 refreshes once and tries again with the new token', async () => {
  const { calls, fetchFn } = fakeAuth((url, auth) => {
    if (url.includes('grant_type=refresh_token')) return { status: 200, body: { access_token: 'fresh-at', refresh_token: 'rt-2' } };
    return auth === `Bearer ${live}` ? { status: 401 } : { status: 204 };
  });
  assert.equal(await endSession({ access: live, refresh: 'rt-1' }, { url: URL, key: KEY, fetch: fetchFn, nowSeconds: NOW }), true);
  assert.deepEqual(calls.map((c) => (isLogout(c) ? 'logout' : isRefresh(c) ? 'refresh' : c.url)), ['logout', 'refresh', 'logout']);
});

test('a refresh token that no longer works, or a network failure, never throws', async () => {
  const dead = fakeAuth(() => ({ status: 400 }));
  assert.equal(await endSession({ access: expired, refresh: 'rt-1' }, { url: URL, key: KEY, fetch: dead.fetchFn, nowSeconds: NOW }), false);
  assert.ok(!dead.calls.some(isLogout), 'no logout without a token Auth accepts');
  const down = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  assert.equal(await endSession({ access: live, refresh: 'rt-1' }, { url: URL, key: KEY, fetch: down, nowSeconds: NOW }), false);
  assert.equal(await endSession({}, { url: URL, key: KEY, fetch: dead.fetchFn, nowSeconds: NOW }), false);
});
