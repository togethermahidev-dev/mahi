import type { NextConfig } from 'next';

// A server-rendered app (not a static export like web/): every page checks the signed-in person
// against staff_users on the server before it shows anything.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Staff pages must never be cached by a browser or a shared cache, type-sniffed, framed or
  // indexed, and are HTTPS only. Images only from this site, data addresses (the authenticator QR
  // code) and Supabase storage links. Referrer-Policy is same-origin, not no-referrer: no-referrer
  // makes browsers send "Origin: null" on this site's own forms, which broke sign-out (S-053).
  // Tests: lib/headers.test.ts
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Content-Security-Policy',
            value:
              "frame-ancestors 'none'; img-src 'self' data: https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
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
