/**
 * "Mahi needs a few permissions", the setup screen after the mates card (owner, 2026-12-13, like
 * Bump's): notifications, contacts, then camera and microphone, one row at a time. Pure and
 * SDK-free so the rules are unit-tested; the screen is src/onboarding/steps/PermissionsStep.tsx and
 * the phone side src/onboarding/permissionsDevice.ts.
 *
 * Each row waits, is asked (the screen dims, Mahi's arrows point at the phone's box, then the
 * phone asks), and ends allowed or refused. A refused row's Tap to fix opens Mahi's page in
 * Settings on iPhone (Apple never shows its box twice) and asks again on Android while the phone
 * still allows it. Refused rows never block Continue.
 */

export type PermissionKey = 'notifications' | 'contacts' | 'camera';

/** waiting: not asked yet. asking: Mahi's arrows and the phone's box are up. */
export type RowState = 'waiting' | 'asking' | 'allowed' | 'refused';

export interface PermissionRow {
  key: PermissionKey;
  title: string;
  /** The small line under the title (until refused: then Tap to fix). */
  line: string;
}

export const PERMISSION_ROWS: readonly PermissionRow[] = [
  { key: 'notifications', title: 'Notifications', line: 'So you know when you’re tagged' },
  { key: 'contacts', title: 'Contacts', line: 'To find your mates' },
  { key: 'camera', title: 'Camera and microphone', line: 'To post your Mahi' },
];

export const TAP_TO_FIX = 'Tap to fix';

/** The rows this build can ask for (a build without the contacts module has no contacts row). */
export function shownRows(available: Record<PermissionKey, boolean>): PermissionRow[] {
  return PERMISSION_ROWS.filter((row) => available[row.key]);
}

/** What the phone says about one permission, in the screen's terms. */
export interface PhoneReading {
  answer: 'allowed' | 'refused' | 'unasked';
  /** Android may show its box again (iPhone: never once refused). */
  canAskAgain: boolean;
}

/** An Expo permission answer as the phone gives it. */
export interface PhonePermission {
  status: 'granted' | 'denied' | 'undetermined';
  granted: boolean;
  canAskAgain: boolean;
  /** Contacts only: iPhone's "limited access" (some contacts) counts as allowed. */
  accessPrivileges?: 'all' | 'limited' | 'none';
}

export function phoneReading(p: PhonePermission): PhoneReading {
  if (p.granted || p.accessPrivileges === 'limited')
    return { answer: 'allowed', canAskAgain: true };
  if (p.status === 'undetermined') return { answer: 'unasked', canAskAgain: true };
  return { answer: 'refused', canAskAgain: p.canAskAgain };
}

/**
 * Notifications as the phone gives them: iPhone's quiet "provisional" counts as allowed, and a
 * refusal Android may still ask again stays a refusal (with `canAskAgain`), so Tap to fix asks
 * there instead of the row going back to waiting.
 */
export function notificationReading(p: PhonePermission, provisional = false): PhoneReading {
  if (provisional) return { answer: 'allowed', canAskAgain: true };
  return phoneReading(p);
}

/**
 * Camera and microphone are one row: allowed when both are, refused when either is (asking again
 * only helps if every refused half may still be asked), else not asked yet.
 */
export function bothReadings(a: PhoneReading, b: PhoneReading): PhoneReading {
  const halves = [a, b];
  const refusedHalves = halves.filter((h) => h.answer === 'refused');
  if (refusedHalves.length > 0) {
    return { answer: 'refused', canAskAgain: refusedHalves.every((h) => h.canAskAgain) };
  }
  if (halves.some((h) => h.answer === 'unasked')) return { answer: 'unasked', canAskAgain: true };
  return { answer: 'allowed', canAskAgain: true };
}

/** A row starts from what the phone already says: only a permission never asked is asked. */
export function initialRowState(reading: PhoneReading): RowState {
  if (reading.answer === 'allowed') return 'allowed';
  if (reading.answer === 'refused') return 'refused';
  return 'waiting';
}

const answered = (s: RowState) => s === 'allowed' || s === 'refused';

/**
 * How many rows show: the first, then one more each time the one above is answered. A row once
 * shown stays (`shownBefore`): a refused row asked again on Android keeps the rows below it.
 */
export function visibleRowCount(states: readonly RowState[], shownBefore = 0): number {
  const firstOpen = states.findIndex((s) => !answered(s));
  const now = firstOpen === -1 ? states.length : firstOpen + 1;
  return Math.max(now, Math.min(shownBefore, states.length));
}

/** The row to ask now: the first waiting row with every row above answered; none while one is asked. */
export function rowToAsk(states: readonly RowState[]): number | null {
  const firstOpen = states.findIndex((s) => !answered(s));
  return firstOpen !== -1 && states[firstOpen] === 'waiting' ? firstOpen : null;
}

/** Continue shows once every row is answered. A refused row doesn't block it. */
export function continueShown(states: readonly RowState[]): boolean {
  return states.length > 0 && states.every(answered);
}

/**
 * Read again when the app comes to the front (back from Settings): a row turned on there becomes
 * allowed, one turned off becomes refused. A row being asked is left alone (the phone's own box
 * also sends the app to the back and front), and a refused row stays refused while the phone says
 * anything but yes, even where Android may ask again.
 */
export function recheckRow(prev: RowState, reading: PhoneReading): RowState {
  if (prev === 'asking') return prev;
  if (reading.answer === 'allowed') return 'allowed';
  if (reading.answer === 'refused') return 'refused';
  return prev;
}

/**
 * What a change plays: 'allowed' (the switch springs blue, the thank-you scribble, a success buzz)
 * whenever a row turns allowed; 'refused' (the doodle burst) only when the phone's box was just
 * answered no.
 */
export function rowMoment(prev: RowState, next: RowState): 'allowed' | 'refused' | null {
  if (prev === next) return null;
  if (next === 'allowed') return 'allowed';
  if (next === 'refused' && prev === 'asking') return 'refused';
  return null;
}

/** Tap to fix: Settings on iPhone; on Android the phone's box again while it may, else Settings. */
export function fixAction(platform: string, canAskAgain: boolean): 'ask' | 'settings' {
  return platform === 'android' && canAskAgain ? 'ask' : 'settings';
}

export function rowLine(row: PermissionRow, state: RowState): string {
  return state === 'refused' ? TAP_TO_FIX : row.line;
}

/** The row is read as one switch: its title and line, on when allowed, Tap to fix when refused. */
export function rowAccessibility(
  row: PermissionRow,
  state: RowState
): { label: string; checked: boolean; hint: string | undefined; busy: boolean } {
  return {
    label: `${row.title}, ${row.line}`,
    checked: state === 'allowed',
    hint: state === 'refused' ? TAP_TO_FIX : undefined,
    busy: state === 'asking',
  };
}
