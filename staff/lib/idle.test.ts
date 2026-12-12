// Run: pnpm --filter ./staff test (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MS, PING_MS, idleExpired, shouldPing } from './idle.ts';

test('staff are signed out after 30 minutes with nothing done', () => {
  assert.equal(IDLE_MS, 30 * 60_000);
  const now = 10 * IDLE_MS;
  assert.equal(idleExpired(String(now - IDLE_MS + 1), now), false);
  assert.equal(idleExpired(String(now - IDLE_MS - 1), now), true);
});

test('a session with no last-seen time, or a broken one, is idle (sign-in always sets it)', () => {
  assert.equal(idleExpired(undefined, 1000), true);
  for (const bad of ['', 'abc', '-5', '1e3x']) assert.equal(idleExpired(bad, IDLE_MS * 3), true, bad);
  // A time in the future (a changed clock or a forged cookie) is refused too.
  assert.equal(idleExpired(String(IDLE_MS * 4), IDLE_MS * 3), true);
});

test('the page tells the server it is in use at most every few minutes', () => {
  assert.ok(PING_MS < IDLE_MS / 2);
  assert.equal(shouldPing(0, PING_MS - 1), false);
  assert.equal(shouldPing(0, PING_MS), true);
});
