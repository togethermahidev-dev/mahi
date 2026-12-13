/**
 * Deleting your account (owner, 2026-10-13): the reasons a person
 * can pick, their own words with "Something else", the list they tick and the word they type.
 * Pure, so it runs under the node-only tests. The server has the last word on the reason
 * (`set_account_deletion_reason`; migration 20261013100000_account_deletion_reasons) and keeps
 * nothing that says who left.
 */
import { ACCOUNT_DELETION } from '@/constants/tokens';
import { CODE_LENGTH } from '@/lib/account';
import { cleanBio, draftBio } from '@/lib/profileAbout';

/**
 * The quick picks, in the order shown. The codes and words are the server's own
 * (`account_deletion_reason_label`): change them together.
 */
export const DELETION_REASONS = [
  { code: 'not_using', label: 'I don’t use it enough' },
  { code: 'friends_not_here', label: 'My friends aren’t on Mahi' },
  { code: 'too_much_pressure', label: 'Tags feel like too much pressure' },
  { code: 'not_working', label: 'Something isn’t working properly' },
  { code: 'privacy', label: 'I’m worried about my privacy' },
  { code: 'new_account', label: 'I’m starting again with a new account' },
  { code: 'other', label: 'Something else' },
  { code: 'rather_not_say', label: 'I’d rather not say' },
] as const;

/** A reason a person can pick. */
export type DeletionReason = (typeof DELETION_REASONS)[number]['code'];

/** What is counted for a deletion: a picked reason, or none (the one-step pop-up). */
export type DeletionReasonCounted = DeletionReason | 'not_given';

/** What goes to the server with the deletion. `note`: their own words, with "Something else". */
export interface DeletionAnswer {
  reason: DeletionReason;
  note: string | null;
}

/** The most characters of their own words. */
export const DELETION_NOTE_MAX = ACCOUNT_DELETION.noteMax;

/** What the person ticks, one by one, before the account can go. */
export const DELETION_CHECKLIST = [
  'Your profile and username',
  'Your posts, photos and videos',
  'Your chats and messages',
  'Your Mahi points',
  'Your friends, followers and tags',
] as const;

/** The word typed to confirm. */
export const DELETE_WORD = 'delete';

/** The words on the sheet. */
export const DELETE_ACCOUNT_COPY = {
  title: 'Delete account',
  whyTitle: 'Why are you leaving?',
  whyHelp: 'Pick the one that fits best. It helps us make Mahi better.',
  notePlaceholder: 'Tell us more, if you like',
  noteHelp: 'Please don’t include names or personal details.',
  next: 'Continue',
  confirmTitle: 'This deletes, for good:',
  alsoGoes: 'Your likes, comments, invites and notifications go too. It can’t be undone.',
  kept: 'We keep your reason for leaving, with nothing that says who you are, and any report made by or about you, for safety. Your activity in our analytics is erased, and crash reports, which hold no name or email, are deleted within 90 days.',
  typeLabel: 'Type delete to confirm',
  confirm: 'Delete account',
  busy: 'Deleting your account…',
  codeLabel: 'Enter the code we emailed you',
  codeHelp: 'For your safety, confirm it’s you with a code sent to your email.',
  sendCode: 'Email me a code',
  providerHelp: 'For your safety, you’ll confirm it’s you first.',
  wrongCode: 'That code didn’t work or has run out. Nothing was deleted.',
} as const;

/**
 * How the person confirms it's them in the last step (S-044: the server deletes only with a
 * sign-in from the last 5 minutes). There is no password (owner, 2026-12-13): an email account
 * (even one that later added Apple or Google) confirms with a code emailed to it, which signs it in
 * again; an Apple or Google account confirms with Apple or Google again.
 */
export type ConfirmMethod = 'code' | 'apple' | 'google';

export function confirmMethod(
  user: { app_metadata?: { provider?: string; providers?: string[] } } | null | undefined
): ConfirmMethod {
  const meta = user?.app_metadata ?? {};
  const providers = Array.isArray(meta.providers) ? meta.providers : [];
  if (providers.includes('email') || meta.provider === 'email') return 'code';
  if (meta.provider === 'apple' || providers.includes('apple')) return 'apple';
  if (meta.provider === 'google' || providers.includes('google')) return 'google';
  return 'code';
}

/** The last button's words. */
export function confirmButtonLabel(method: ConfirmMethod): string {
  if (method === 'apple') return 'Confirm with Apple and delete';
  if (method === 'google') return 'Confirm with Google and delete';
  return DELETE_ACCOUNT_COPY.confirm;
}

/** Their words while typing: one line, like a bio. */
export function draftDeletionNote(text: string): string {
  return draftBio(text);
}

/** The counter under the field: "12/180", and whether that is too many. An emoji counts once. */
export function deletionNoteCounter(draft: string): { text: string; over: boolean } {
  const length = Array.from(cleanBio(draft)).length;
  return { text: `${length}/${DELETION_NOTE_MAX}`, over: length > DELETION_NOTE_MAX };
}

/**
 * What to send: the reason, and their words as the server would keep them (the same tidy-up as a
 * bio), only with "Something else". Nothing written = no words.
 */
export function deletionAnswer(reason: DeletionReason, draft: string): DeletionAnswer {
  const note = reason === 'other' ? cleanBio(draft) : '';
  return { reason, note: note === '' ? null : note };
}

/** Step 1 goes on once a reason is picked; the words are optional but must fit. */
export function canContinueDeletion(reason: DeletionReason | null, draft: string): boolean {
  if (reason === null) return false;
  return reason !== 'other' || !deletionNoteCounter(draft).over;
}

/**
 * Step 2: every line ticked, the word typed (capitals and spaces around it don't matter), and the
 * whole emailed code entered when one is asked for (`code` null = not asked: Apple or Google).
 */
export function canDeleteAccount(
  ticked: readonly boolean[],
  typed: string,
  code: string | null = null
): boolean {
  return (
    ticked.length === DELETION_CHECKLIST.length &&
    ticked.every(Boolean) &&
    typed.trim().toLowerCase() === DELETE_WORD &&
    (code === null || (code.length === CODE_LENGTH && /^\d+$/.test(code)))
  );
}
