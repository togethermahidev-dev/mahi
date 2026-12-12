// Run: pnpm test:staff (node's own test runner; no packages needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import nextConfig from '../next.config.ts';

test('every staff page is never cached, sniffed, framed or indexed, and is HTTPS only', async () => {
  const rules = await nextConfig.headers!();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, '/:path*');
  const values = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]));
  assert.deepEqual(values, {
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': values['Content-Security-Policy'],
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Robots-Tag': 'noindex, nofollow',
  });
});

// "no-referrer" makes browsers send "Origin: null" on a form post, which the sign-out check
// refuses: the sign-out button did nothing (S-053). "same-origin" keeps the real origin on this
// site's own forms and still sends nothing to other sites.
test('the referrer policy keeps the origin on this site and sends nothing elsewhere', async () => {
  const rules = await nextConfig.headers!();
  const policy = rules[0].headers.find((h) => h.key === 'Referrer-Policy')?.value;
  assert.ok(policy === 'same-origin' || policy === 'strict-origin-when-cross-origin', policy);
});

// A full content policy (security review): nothing loads from anywhere but this site, except
// pictures from Supabase storage and data addresses (the authenticator QR code). The browser never
// talks to Supabase or anyone else.
test('the content policy allows only this site, plus storage pictures', async () => {
  const rules = await nextConfig.headers!();
  const csp = rules[0].headers.find((h) => h.key === 'Content-Security-Policy')!.value;
  const parts = Object.fromEntries(
    csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources.join(' ')]),
  );
  assert.equal(parts['default-src'], "'self'");
  assert.equal(parts['script-src'], "'self' 'unsafe-inline'");
  assert.equal(parts['style-src'], "'self' 'unsafe-inline'");
  assert.equal(parts['img-src'], "'self' data: https://*.supabase.co");
  assert.equal(parts['font-src'], "'self'");
  assert.equal(parts['connect-src'], "'self'");
  assert.equal(parts['manifest-src'], "'self'");
  assert.equal(parts['worker-src'], "'none'");
  assert.equal(parts['object-src'], "'none'");
  assert.equal(parts['base-uri'], "'self'");
  assert.equal(parts['form-action'], "'self'");
  assert.equal(parts['frame-ancestors'], "'none'");
  assert.ok('upgrade-insecure-requests' in parts);
  assert.doesNotMatch(csp, /unsafe-eval/, 'no eval outside the dev server');
});
