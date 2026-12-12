// The portal's own limits on sign-in and code tries. Every try reaches Supabase Auth from the
// portal server's one address, so without these one caller could use up Auth's limit for that
// address and lock real staff out, or guess passwords as fast as Auth allows. Counted in this
// server's memory: each running copy counts on its own, which still stops one caller hammering it.
// Pure, so node's test runner checks it (loginLimit.test.ts).

export type Limit = { max: number; windowMs: number };

const WINDOW = 15 * 60_000;

export const LIMITS = {
  email: { max: 10, windowMs: WINDOW },
  address: { max: 30, windowMs: WINDOW },
  code: { max: 10, windowMs: WINDOW },
} satisfies Record<string, Limit>;

/** A fixed-window counter: hit(key) is false once the key has passed `max` in this window. */
export function createLimiter({ max, windowMs }: Limit) {
  const windows = new Map<string, { start: number; hits: number }>();
  return {
    hit(key: string, now: number = Date.now()): boolean {
      const start = now - (now % windowMs);
      const w = windows.get(key);
      if (!w || w.start !== start) {
        if (windows.size > 10_000) windows.clear(); // never grows without end
        windows.set(key, { start, hits: 1 });
        return true;
      }
      w.hits += 1;
      return w.hits <= max;
    },
  };
}

/**
 * What the sign-in form says. A right password on an account that isn't staff reads exactly like a
 * wrong password, so the portal never tells a stranger which emails are staff, or confirms
 * someone's app password.
 */
export function signInRefusal(kind: 'wrong' | 'not_staff' | 'limited'): string {
  if (kind === 'limited') return 'Too many tries. Wait 15 minutes, then try again.';
  return "That email and password don't match. Try again.";
}

/** The keys one sign-in try counts against. */
export function loginKeys(email: string, address: string): [string, string] {
  return [`email:${email.trim().toLowerCase()}`, `addr:${address}`];
}

const ADDRESS = /^[0-9A-Fa-f.:]{2,45}$/;

// Headers the host sets itself, overwriting anything the caller sent: Vercel's own and its
// x-real-ip, and Netlify's. Checked in this order.
const HOST_HEADERS = ['x-vercel-forwarded-for', 'x-nf-client-connection-ip', 'x-real-ip'];

/**
 * The caller's address, for the per-address limit. A host header wins. Without one, only the LAST
 * x-forwarded-for entry is used (the one the nearest proxy added): the first is whatever the caller
 * typed, so trusting it would let anyone pick a new address for every try. Anything not shaped like
 * an address shares one 'unknown' key. See README (Deploying).
 */
export function clientAddress(headers: Headers): string {
  const own = HOST_HEADERS.map((name) => headers.get(name)).find((v) => v && v.trim());
  const value = (own ? own.split(',')[0] : (headers.get('x-forwarded-for')?.split(',').at(-1) ?? '')).trim();
  return ADDRESS.test(value) ? value.toLowerCase() : 'unknown';
}

export const emailLimiter = createLimiter(LIMITS.email);
export const addressLimiter = createLimiter(LIMITS.address);
export const codeLimiter = createLimiter(LIMITS.code);
