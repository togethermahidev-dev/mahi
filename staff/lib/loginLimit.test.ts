// Run: pnpm --filter ./staff test (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, clientAddress, createLimiter, loginKeys, signInRefusal } from './loginLimit.ts';

test('a counter lets `max` tries through in a window, then refuses until the next window', () => {
  const limiter = createLimiter({ max: 3, windowMs: 1000 });
  assert.deepEqual([1, 2, 3, 4].map(() => limiter.hit('k', 5000)), [true, true, true, false]);
  assert.equal(limiter.hit('other', 5000), true, 'each key counts on its own');
  assert.equal(limiter.hit('k', 6000), true, 'a new window starts again');
});

test('the limits are per email, per address and per person at the code step', () => {
  assert.ok(LIMITS.email.max <= 10);
  assert.ok(LIMITS.address.max >= LIMITS.email.max);
  assert.ok(LIMITS.code.max <= 10);
  for (const l of Object.values(LIMITS)) assert.equal(l.windowMs, 15 * 60_000);
});

test('a wrong password and a right password on an account that is not staff read the same', () => {
  assert.equal(signInRefusal('wrong'), signInRefusal('not_staff'));
  assert.doesNotMatch(signInRefusal('not_staff'), /staff/i);
  assert.match(signInRefusal('limited'), /15 minutes/);
});

test('an email counts the same whatever its case or spaces', () => {
  assert.deepEqual(loginKeys(' Joe@Example.com ', '1.2.3.4'), ['email:joe@example.com', 'addr:1.2.3.4']);
});

test("the caller's address comes from the first forwarded address; anything odd shares one key", () => {
  const h = (init: Record<string, string>) => new Headers(init);
  assert.equal(clientAddress(h({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' })), '203.0.113.9');
  assert.equal(clientAddress(h({ 'x-real-ip': '2001:DB8::1' })), '2001:db8::1');
  assert.equal(clientAddress(h({ 'x-forwarded-for': '<script>' })), 'unknown');
  assert.equal(clientAddress(h({})), 'unknown');
});
