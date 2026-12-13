/**
 * "You might know them", the setup screen after the share link (owner, 2026-12-13, like Bump's):
 * the people in your contacts who are on Mahi, each with Follow. Pure so the rules are
 * unit-tested; the screen is src/onboarding/steps/MatesStep.tsx and the look itself
 * src/lib/contactLook.ts (the same one "Find friends in your contacts" makes).
 *
 * The list can be withdrawn (contacts change, people leave or go private), so it loads fresh each
 * time and is never kept on the phone (owner, 2026-12-13): a loading state, then the server's
 * answer. It never asks for contacts itself: the permissions screen did.
 */
import {
  buildRows,
  followLabel,
  type ContactsAccess,
  type DeviceContact,
  type MatchPhase,
  type MatchedAccount,
} from '@/lib/contactMatch';
import type { PhoneReading } from '@/lib/permissionRows';

export interface MightKnowRow {
  account: MatchedAccount;
  /** Their name in your contacts, when one of your contacts found them. */
  contactName: string | null;
}

/** The people on Mahi from one look, as "Find friends in your contacts" lists them. */
export function mightKnowAccounts({
  contacts,
  matches,
  contactIdsByHash,
}: {
  contacts: readonly DeviceContact[];
  matches: readonly MatchedAccount[];
  contactIdsByHash: Readonly<Record<string, string[]>>;
}): MightKnowRow[] {
  return buildRows({ contacts, matches, contactIdsByHash, query: '' }).flatMap((row) =>
    row.kind === 'account' ? [{ account: row.account, contactName: row.contactName }] : []
  );
}

/** "+ Follow" (or "+ Follow back") until a tap; then the server's answer (Requested for private). */
export function mateButtonLabel(
  following: boolean,
  followsYou: boolean,
  requested: boolean
): string {
  const label = followLabel(following, followsYou, requested);
  return following || requested ? label : `+ ${label}`;
}

export function matesFooterLabel(followedSomeone: boolean): string {
  return followedSomeone ? 'Continue' : 'Continue without following';
}

/** Someone shown is followed or asked (the follow store's word first, then the server's). */
export function anyFollowed(
  shown: readonly MatchedAccount[],
  followingByMe: Readonly<Record<string, boolean>>,
  requestedByMe: Readonly<Record<string, boolean>>
): boolean {
  return shown.some(
    (a) => (followingByMe[a.id] ?? a.is_following) || (requestedByMe[a.id] ?? a.requested === true)
  );
}

/** The contacts permission as this screen reads it (src/lib/permissionRows.ts phoneReading). */
export function matesAccess(reading: PhoneReading): ContactsAccess {
  if (reading.answer === 'allowed') return 'granted';
  return reading.answer === 'refused' ? 'denied' : 'ask';
}

export type MatesView = 'loading' | 'list' | 'nobody' | 'refused' | 'error';

/** Loading until the permission is read and the look is back; then the list or a short line. */
export function matesView(
  access: ContactsAccess | null,
  phase: MatchPhase,
  count: number
): MatesView {
  if (access === null) return 'loading';
  if (access !== 'granted') return 'refused';
  if (phase === 'error') return 'error';
  if (phase !== 'ready') return 'loading';
  return count > 0 ? 'list' : 'nobody';
}

/** The short friendly line when there's nobody to show. */
export const MATES_EMPTY = {
  nobody: 'None of your contacts are on Mahi yet. Your share link brings them in.',
  refused: 'Mahi can’t see your contacts, so there’s nobody to show here yet.',
} as const;

/**
 * No dead end: with nobody to show, your invite link (Share and Copy link) sits under the line;
 * with contacts refused, Open Settings too, so they can be turned on there.
 */
export function matesWayOut(
  view: MatesView,
  access: ContactsAccess | null
): { link: boolean; settings: boolean } {
  const empty = view === 'nobody' || view === 'refused';
  return { link: empty, settings: view === 'refused' && access === 'denied' };
}
