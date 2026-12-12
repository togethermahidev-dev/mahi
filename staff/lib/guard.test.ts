// Run: pnpm test:staff (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accessFor,
  canDo,
  parseRole,
  readCode,
  safeNext,
  sameSiteForm,
  secondStep,
  setUpRefusal,
  tokenAal,
  tokenExpiresSoon,
} from './guard.ts';

test('a person not signed in goes to the sign-in page', () => {
  assert.equal(accessFor({ signedIn: false, role: null, aal: null }), 'sign-in');
  // A role without a session means nothing: still sign in.
  assert.equal(accessFor({ signedIn: false, role: 'admin', aal: 'aal2' }), 'sign-in');
});

test('a signed-in person who is not staff is signed out', () => {
  assert.equal(accessFor({ signedIn: true, role: null, aal: 'aal1' }), 'sign-out');
  assert.equal(accessFor({ signedIn: true, role: null, aal: 'aal2' }), 'sign-out');
});

test('admins and moderators are let in only after the authenticator code', () => {
  assert.equal(accessFor({ signedIn: true, role: 'admin', aal: 'aal2' }), 'allow');
  assert.equal(accessFor({ signedIn: true, role: 'moderator', aal: 'aal2' }), 'allow');
});

test('staff with only a password (or an unknown level) are sent to the code step', () => {
  for (const aal of ['aal1', null, '', 'AAL2', 'aal3']) {
    assert.equal(accessFor({ signedIn: true, role: 'admin', aal }), 'second-step', String(aal));
    assert.equal(accessFor({ signedIn: true, role: 'moderator', aal }), 'second-step', String(aal));
  }
});

test('the code step: done at aal2, a code when an authenticator is set up, else set one up', () => {
  const totp = (id: string, status: string) => ({ id, factor_type: 'totp', status });
  assert.deepEqual(secondStep('aal2', [totp('f1', 'verified')]), { step: 'done' });
  assert.deepEqual(secondStep('aal1', [totp('f1', 'verified')]), { step: 'code', factorId: 'f1' });
  // The first verified authenticator app is used; half-finished ones are ignored.
  assert.deepEqual(secondStep('aal1', [totp('f0', 'unverified'), totp('f1', 'verified'), totp('f2', 'verified')]), {
    step: 'code',
    factorId: 'f1',
  });
  assert.deepEqual(secondStep('aal1', []), { step: 'enrol' });
  assert.deepEqual(secondStep('aal1', undefined), { step: 'enrol' });
  assert.deepEqual(secondStep('aal1', [totp('f0', 'unverified')]), { step: 'enrol' });
  // A verified phone factor is not an authenticator app.
  assert.deepEqual(secondStep('aal1', [{ id: 'p1', factor_type: 'phone', status: 'verified' }]), { step: 'enrol' });
  assert.deepEqual(secondStep(null, [totp('f1', 'verified')]), { step: 'code', factorId: 'f1' });
});

test('with the set-up codes: only the approved authenticator app counts', () => {
  const totp = (id: string, status: string) => ({ id, factor_type: 'totp', status });
  assert.deepEqual(secondStep('aal1', [totp('f1', 'verified')], 'f1'), { step: 'code', factorId: 'f1' });
  assert.deepEqual(secondStep('aal2', [totp('f1', 'verified')], 'f1'), { step: 'done' });
  // An app the owner's set-up code never approved (or a second one): blocked, even at aal2.
  assert.deepEqual(secondStep('aal1', [totp('f1', 'verified')], null), { step: 'blocked' });
  assert.deepEqual(secondStep('aal2', [totp('f1', 'verified'), totp('f2', 'verified')], 'f1'), { step: 'blocked' });
  assert.deepEqual(secondStep('aal1', [totp('f0', 'unverified')], null), { step: 'enrol' });
});

test('staff at aal2 with an unapproved authenticator app go back to the code step', () => {
  assert.equal(accessFor({ signedIn: true, role: 'admin', aal: 'aal2', appApproved: false }), 'second-step');
  assert.equal(accessFor({ signedIn: true, role: 'admin', aal: 'aal2', appApproved: true }), 'allow');
});

test('the set-up code answer in plain words', () => {
  assert.equal(setUpRefusal(true, null), null);
  assert.match(setUpRefusal(false, null)!, /wrong or has expired/);
  assert.match(setUpRefusal(null, { code: '54000' })!, /Wait an hour/);
  assert.match(setUpRefusal(null, { code: '42501' })!, /couldn't be finished/);
  assert.match(setUpRefusal('yes', null)!, /couldn't be finished/);
});

test('a 6-digit code is read with spaces allowed; anything else is refused', () => {
  assert.equal(readCode('123456'), '123456');
  assert.equal(readCode(' 123 456 '), '123456');
  for (const bad of [null, '', '12345', '1234567', '12345a', '١٢٣٤٥٦', '123-456']) {
    assert.equal(readCode(bad), null, String(bad));
  }
});

test("a token's assurance level is read from it; anything unreadable has none", () => {
  const token = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;
  assert.equal(tokenAal(token({ aal: 'aal2' })), 'aal2');
  assert.equal(tokenAal(token({ aal: 'aal1' })), 'aal1');
  assert.equal(tokenAal(token({})), null);
  assert.equal(tokenAal(token({ aal: 2 })), null);
  assert.equal(tokenAal('not-a-token'), null);
  assert.equal(tokenAal(undefined), null);
});

test('only the two known roles count; anything else is not staff', () => {
  assert.equal(parseRole('admin'), 'admin');
  assert.equal(parseRole('moderator'), 'moderator');
  for (const bad of [null, undefined, '', 'Admin', 'owner', 1, true, {}, ['admin']]) {
    assert.equal(parseRole(bad), null, `role ${JSON.stringify(bad)}`);
  }
});

test('ban and unban are for admins only', () => {
  assert.equal(canDo('admin', 'ban_user'), true);
  assert.equal(canDo('admin', 'unban_user'), true);
  assert.equal(canDo('moderator', 'ban_user'), false);
  assert.equal(canDo('moderator', 'unban_user'), false);
});

test('moderators can do every other action', () => {
  for (const action of [
    'dismiss_report',
    'review_report',
    'hide_post',
    'unhide_post',
    'remove_comment',
    'restore_comment',
    'remove_message',
    'restore_message',
    'warn_user',
    'suspend_user',
  ] as const) {
    assert.equal(canDo('moderator', action), true, action);
    assert.equal(canDo('admin', action), true, action);
  }
});

test('someone without a role can do nothing', () => {
  assert.equal(canDo(null, 'dismiss_report'), false);
  assert.equal(canDo(null, 'ban_user'), false);
});

test('after sign-in, only a path on this site is followed; otherwise the overview', () => {
  assert.equal(safeNext('/reports/abc'), '/reports/abc');
  assert.equal(safeNext(null), '/');
  assert.equal(safeNext(''), '/');
  assert.equal(safeNext('https://evil.example'), '/');
  assert.equal(safeNext('//evil.example'), '/');
  assert.equal(safeNext('/\\evil.example'), '/');
  assert.equal(safeNext('/login'), '/');
  // The code step is part of signing in: going back to it after would loop.
  assert.equal(safeNext('/login/code'), '/');
  assert.equal(safeNext('/login/code?next=%2F'), '/');
  assert.equal(safeNext('/loginx'), '/loginx');
  // Browsers drop tabs and newlines in a URL, so "/\t/evil.example" would become "//evil.example".
  assert.equal(safeNext('/\t/evil.example'), '/');
  assert.equal(safeNext('/\n/evil.example'), '/');
  assert.equal(safeNext('/\r\\evil.example'), '/');
});

test('a token is refreshed when it ends within a minute, or cannot be read', () => {
  const now = 1_000_000;
  const token = (exp: number) =>
    `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.y`;
  assert.equal(tokenExpiresSoon(token(now + 3600), now), false);
  assert.equal(tokenExpiresSoon(token(now + 30), now), true);
  assert.equal(tokenExpiresSoon(token(now - 1), now), true);
  assert.equal(tokenExpiresSoon('not-a-token', now), true);
});

test('sign-out: a form posted from this site passes', () => {
  // Modern browsers: Sec-Fetch-Site says where the form came from, even when Origin is "null".
  assert.equal(sameSiteForm({ secFetchSite: 'same-origin', origin: 'https://staff.example.com', host: 'staff.example.com' }), true);
  assert.equal(sameSiteForm({ secFetchSite: 'same-origin', origin: 'null', host: 'staff.example.com' }), true);
  assert.equal(sameSiteForm({ secFetchSite: 'same-origin', origin: null, host: 'staff.example.com' }), true);
  // Older browsers without Sec-Fetch-Site: the Origin host must be this host.
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'https://staff.example.com', host: 'staff.example.com' }), true);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'http://localhost:3001', host: 'localhost:3001' }), true);
});

test('sign-out: a form posted from another site, or from nowhere, is refused', () => {
  for (const secFetchSite of ['cross-site', 'same-site', 'none']) {
    // Another site's form, even one that claims the right Origin.
    assert.equal(sameSiteForm({ secFetchSite, origin: 'https://staff.example.com', host: 'staff.example.com' }), false, secFetchSite);
    assert.equal(sameSiteForm({ secFetchSite, origin: null, host: 'staff.example.com' }), false, secFetchSite);
  }
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'https://evil.example', host: 'staff.example.com' }), false);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'https://staff.example.com.evil.example', host: 'staff.example.com' }), false);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'null', host: 'staff.example.com' }), false);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: null, host: 'staff.example.com' }), false);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'not a url', host: 'staff.example.com' }), false);
  assert.equal(sameSiteForm({ secFetchSite: null, origin: 'https://staff.example.com', host: null }), false);
  assert.equal(sameSiteForm({ secFetchSite: 'SAME-ORIGIN', origin: null, host: 'staff.example.com' }), false);
});
