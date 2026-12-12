// Run: pnpm --filter ./staff test (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorReportOptions, scrubEvent, scrubText } from './errorReport.ts';

test('off until the address is set', () => {
  assert.equal(errorReportOptions({}), null);
  assert.equal(errorReportOptions({ SENTRY_DSN: '' }), null);
  assert.equal(errorReportOptions({ SENTRY_DSN: '   ' }), null);
});

test('with the address: errors only, no personal data, no performance tracing', () => {
  const o = errorReportOptions({ SENTRY_DSN: 'https://k@o1.ingest.de.sentry.io/2', NODE_ENV: 'production' });
  assert.ok(o);
  assert.equal(o.dsn, 'https://k@o1.ingest.de.sentry.io/2');
  assert.equal(o.sendDefaultPii, false);
  assert.equal(o.tracesSampleRate, 0);
  assert.equal(o.environment, 'staff-production');
  assert.equal(typeof o.beforeSend, 'function');
});

test('emails, tokens, keys and long codes are taken out of text', () => {
  const t = scrubText(
    'failed for sam@example.com with Bearer abc.def eyJhbGc.eyJzdWI.sig sb_secret_123abc and ' +
      'A'.repeat(40)
  );
  assert.ok(!t.includes('sam@example.com'));
  assert.ok(!t.includes('abc.def'));
  assert.ok(!t.includes('eyJhbGc'));
  assert.ok(!t.includes('sb_secret_123abc'));
  assert.ok(!t.includes('A'.repeat(40)));
});

test('a report keeps the error and the page, never the request contents or who it was', () => {
  const out = scrubEvent({
    message: 'boom for sam@example.com',
    exception: { values: [{ type: 'Error', value: 'no row for sam@example.com' }] },
    request: {
      url: 'https://staff.example.com/reports/9?email=sam@example.com',
      method: 'POST',
      headers: { cookie: 'sb=secret', authorization: 'Bearer x' },
      cookies: { sb: 'secret' },
      data: { password: 'hunter2' },
      query_string: 'email=sam@example.com',
    },
    user: { id: 'u1', email: 'sam@example.com', ip_address: '1.2.3.4' },
    breadcrumbs: [{ message: 'fetch sam@example.com' }],
    extra: { body: 'anything' },
  });
  assert.equal(out.message, 'boom for [email]');
  assert.equal(out.exception?.values?.[0]?.value, 'no row for [email]');
  assert.deepEqual(out.request, { url: 'https://staff.example.com/reports/9', method: 'POST' });
  assert.equal(out.user, undefined);
  assert.equal(out.breadcrumbs, undefined);
  assert.equal(out.extra, undefined);
});
