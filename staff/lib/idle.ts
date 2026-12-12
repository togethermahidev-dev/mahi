// Signing staff out after time with nothing done. The server keeps when a request last came in an
// httpOnly cookie (proxy.ts) and ends the session when it is older than IDLE_MS; the open page
// (components/StaffLock.tsx) also signs out on its own timer and, while someone is using it, tells
// the server at most every PING_MS. Pure, so node's test runner checks it (idle.test.ts).

export const IDLE_MS = 30 * 60_000;
export const PING_MS = 5 * 60_000;
export const SEEN_COOKIE = 'mahi_staff_seen';

/**
 * Has the session sat unused too long? Only asked when session cookies are present. Sign-in always
 * sets the time, so a missing one (deleted, or never set) counts as idle, like a broken one.
 */
export function idleExpired(seen: string | undefined, now: number = Date.now()): boolean {
  if (seen === undefined) return true;
  if (!/^[0-9]+$/.test(seen)) return true;
  const at = Number(seen);
  return at > now || now - at > IDLE_MS;
}

/** Should the page tell the server it is in use? */
export function shouldPing(lastPing: number, now: number): boolean {
  return now - lastPing >= PING_MS;
}
