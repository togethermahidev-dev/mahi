/**
 * When the update screens may appear. A restart mid-task would lose a half-made post, so:
 *
 *   - "Update ready" appears ONLY at a safe spot — the app itself or the signed-out welcome
 *     screen — with nothing holding it (a post being made or saved, a sign-in sheet open), the
 *     keyboard down and the app in front.
 *   - The launch "Downloading update" cover never goes up over a text field in use, a sign-up or
 *     onboarding step, or an open sign-in sheet: that update downloads quietly and waits for
 *     "Update ready".
 *
 *   setUpdateSpot('app')                       // App.tsx, on every change of what it shows
 *   useHoldUpdateWhile(visible, 'signin')      // a sign-in sheet while open
 *   const release = holdUpdate('save', maxMs)  // a task, released when it ends
 *
 * Holds live in memory only (a restart clears them) and a task's hold can have a time limit, so a
 * missed release never holds an update for good. The worst case is the next full start, which
 * installs the downloaded update by itself.
 */
import { useEffect } from 'react';

export type HoldKind = 'save' | 'signin';

/** What App.tsx is showing. */
export type UpdateSpot = 'starting' | 'welcome' | 'signup' | 'onboarding' | 'app' | 'blocked';

const SAFE_SPOTS: readonly UpdateSpot[] = ['app', 'welcome'];
const NO_COVER_SPOTS: readonly UpdateSpot[] = ['signup', 'onboarding', 'blocked'];

let spot: UpdateSpot = 'starting';
let nextId = 1;
const holds = new Map<number, { kind: HoldKind; until: number | null }>();

export function setUpdateSpot(next: UpdateSpot): void {
  spot = next;
}

/** Hold the update screens until the returned release is called (or `maxMs` passes). */
export function holdUpdate(kind: HoldKind, maxMs?: number, now = Date.now()): () => void {
  const id = nextId++;
  holds.set(id, { kind, until: maxMs === undefined ? null : now + maxMs });
  return () => {
    holds.delete(id);
  };
}

/** Hold while a task runs; released when it ends, also when it fails. */
export async function holdWhile<T>(
  task: () => Promise<T>,
  kind: HoldKind,
  maxMs: number
): Promise<T> {
  const release = holdUpdate(kind, maxMs);
  try {
    return await task();
  } finally {
    release();
  }
}

/** Hold while `active` (a sheet that is open, a post being made). */
export function useHoldUpdateWhile(active: boolean, kind: HoldKind): void {
  useEffect(() => {
    if (!active) return;
    return holdUpdate(kind);
  }, [active, kind]);
}

function held(now: number, kind?: HoldKind): boolean {
  for (const h of holds.values()) {
    if (kind && h.kind !== kind) continue;
    if (h.until === null || now < h.until) return true;
  }
  return false;
}

export function canShowUpdateNow(o: {
  keyboardVisible: boolean;
  appActive: boolean;
  now?: number;
}): boolean {
  if (!o.appActive || o.keyboardVisible) return false;
  if (!SAFE_SPOTS.includes(spot)) return false;
  return !held(o.now ?? Date.now());
}

/** May the launch "Downloading update" cover go up now? */
export function canCoverAtLaunch(o: { inputFocused: boolean; now?: number }): boolean {
  if (o.inputFocused) return false;
  if (NO_COVER_SPOTS.includes(spot)) return false;
  return !held(o.now ?? Date.now(), 'signin');
}

/** Tests only. */
export function resetUpdateHolds(): void {
  holds.clear();
  spot = 'starting';
}
