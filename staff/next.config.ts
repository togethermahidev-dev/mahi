import type { NextConfig } from 'next';

// A server-rendered app (not a static export like web/): every page checks the signed-in person
// against staff_users on the server before it shows anything.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The portal is built on the Mac and uploaded ready-built. Next copies the local settings files
  // (.env.local and friends) into every server function it builds; leave them out so this Mac's
  // keys never reach the host, which has its own settings. Tests: lib/hosting.test.ts
  outputFileTracingExcludes: { '*': ['**/.env*'] },
  // Staff pages must never be cached by a browser or a shared cache, type-sniffed, framed or
  // indexed, and are HTTPS only. A full content policy: scripts, styles, fonts and requests only
  // from this site (the browser never talks to Supabase or anyone else); pictures only from this
  // site, data addresses (the authenticator QR code) and Supabase storage links. Next's own page
  // scripts are inline, so script-src keeps 'unsafe-inline'; its dev server also needs eval.
  // Referrer-Policy is same-origin, not no-referrer: no-referrer makes browsers send
  // "Origin: null" on this site's own forms, which broke sign-out (S-053).
  // Tests: lib/headers.test.ts
  async headers() {
    const isDev = process.env.NODE_ENV === 'development';
    const dev = isDev ? " 'unsafe-eval'" : '';
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://*.supabase.co",
      "font-src 'self'",
      "connect-src 'self'",
      "manifest-src 'self'",
      "worker-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      // Not on the dev server, which runs on plain http://localhost.
      ...(isDev ? [] : ['upgrade-insecure-requests']),
    ].join('; ');
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
};

export default nextConfig;
