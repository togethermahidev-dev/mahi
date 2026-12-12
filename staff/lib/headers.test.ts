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
    'Content-Security-Policy':
      "frame-ancestors 'none'; img-src 'self' data: https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'",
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
