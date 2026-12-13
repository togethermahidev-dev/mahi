/**
 * Tag slots (core since 2026-10-09; owner 2026-10-03): every slot of a post is filled on the tag
 * screen — a friend tagged, an in-app invite for someone on Mahi who isn't a friend yet, or a
 * link shared the moment you tap. Each slot says where it's at; the server is the source
 * (`get_tag_slots`, migration 20261003120000_tag_slots) and the screen shows your own taps at
 * once. Nothing here is kept on the phone: slots expire.
 *
 * Pure (type imports only) so it runs under the node-only jest harness.
 */
import type { InviteVia } from './myInvites';

export type SlotKind = 'friend' | 'request' | 'link';
export type SlotState =
  | 'link_ready'
  | 'shared'
  | 'joined'
  | 'invite_sent'
  | 'accepted'
  | 'tagged'
  | 'answered'
  | 'missed'
  | 'declined'
  | 'expired'
  | 'cancelled';

/** One row of `get_tag_slots`. */
export type TagSlot = {
  challenge_id: string;
  kind: SlotKind;
  state: SlotState;
  user_id: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  token: string | null;
  code: string | null;
  url: string | null;
  expires_at: string | null;
  server_now: string;
  created_at: string;
};

/** A slot on screen: from the server, or still being made after a tap (`pending`). */
export type ScreenSlot = TagSlot & { pending?: boolean };

const STATE_TEXT: Record<SlotState, string> = {
  link_ready: 'Link ready',
  shared: 'Sent',
  joined: 'Joined · following',
  invite_sent: 'Request sent',
  accepted: 'Accepted',
  tagged: 'Tagged',
  answered: 'Answered',
  missed: 'Missed',
  declined: 'Not now',
  expired: 'Ended',
  cancelled: 'Ended',
};

export function slotStateText(state: SlotState): string {
  return STATE_TEXT[state];
}

/** The name under a slot: its person, or "Link 2" for a link nobody has joined from yet. */
export function slotLabel(slot: ScreenSlot, index: number): string {
  return slot.username ? `@${slot.username}` : `Link ${index + 1}`;
}

/**
 * The preview's Post button: "Post" when every tag is filled, else what's still missing ("Tag 3
 * mates to post", "Tag 1 more mate to post"). `anyTagged`: a friend, invite or slot is in.
 */
export function postButtonLabel(missing: number, anyTagged: boolean): string {
  if (missing <= 0) return 'Post';
  const mates = missing === 1 ? 'friend' : 'friends';
  return anyTagged
    ? `Challenge ${missing} more ${mates} to post`
    : `Challenge ${missing} ${mates} to post`;
}

export function inviteBlockedReason({
  filled,
  maxTags,
}: {
  filled: number;
  maxTags: number;
}): string | null {
  if (filled >= maxTags)
    return maxTags === 1 ? 'You’ve picked your mate' : `All ${maxTags} tags used`;
  return null;
}

/**
 * The tag screen's words (core workflow, 2026-10-09). Its Post button is the confirmation, so the
 * footer says what posting starts. `maxTags`: 1 on a first post, the tag count on an answer.
 */
export function tagScreenWords(maxTags: number): { title: string; prompt: string; footer: string } {
  const one = maxTags === 1;
  const who = one ? '1 mate' : `${maxTags} friends`;
  return {
    title: `Tag ${who}`,
    prompt: `Pick ${who} you want to see show up on Mahi.`,
    footer: `${one ? 'Your mate gets' : 'Your mates get'} 60 hours to answer. You can edit your caption for 1 hour.`,
  };
}

/** The card inside the preview when a first post is posted with nobody tagged. */
export const HOLD_UP = {
  title: 'Hold up ✋',
  line: 'Tag a friend to post your first Mahi. They’ll get a link to show up as well.',
  button: 'Tag mates',
} as const;

/** Where a link can be sent from the tag screen and the share sheet. */
export type ShareTarget = 'whatsapp' | 'messages' | 'snapchat' | 'instagram' | 'more';

/**
 * The buttons shown. Snapchat and Instagram are not: a button for one must open that app's own
 * share screen (owner, 2026-10-10). The Invite a friend sheet adds both with the switch
 * `social-invites` (src/lib/socialInvite.ts, decision #253); everywhere else both are reached
 * through "More…", the phone's own sheet.
 */
export const SHARE_TARGETS: readonly { target: ShareTarget; label: string }[] = [
  { target: 'whatsapp', label: 'WhatsApp' },
  { target: 'messages', label: 'Messages' },
  // The phone's own sheet: Copy and every other app.
  { target: 'more', label: 'More…' },
];

/**
 * How a send is recorded: Snap and IG go through the share sheet until a native build adds their
 * kits, so they are `share`; WhatsApp or Messages straight to a picked contact is `contact`.
 */
export function shareTargetVia(target: ShareTarget, toContact: boolean): InviteVia {
  if (target === 'whatsapp' || target === 'messages') return toContact ? 'contact' : target;
  return 'share';
}

/**
 * Someone from your contacts who is on Mahi: tagged when you follow each other (and your tag on
 * them isn't still open), otherwise sent a tag request. The server refuses a non-friend in a
 * post's tagged people.
 */
export function contactPersonAction(
  account: { is_following: boolean; follows_you: boolean },
  openTag: boolean
): 'tag' | 'invite' | 'none' {
  if (!(account.is_following && account.follows_you)) return 'invite';
  return openTag ? 'none' : 'tag';
}

/**
 * How a tag reaches someone, from their "Who can tag you" control (the server's `tag_mode`):
 * straight away, as a request they accept, or not at all. An older server sends none: friends
 * are tagged, anyone else gets a request.
 */
export type TagMode = 'direct' | 'request' | 'none';

/** What tapping someone in the list does, and the note under their name. */
export function personAction(
  person: { is_friend: boolean; has_open_tag: boolean; tagged_you: boolean; tag_mode?: TagMode },
  selected: boolean
): { action: 'tag' | 'untag' | 'invite' | 'none'; note: string | null } {
  if (selected) return { action: 'untag', note: null };
  if (person.has_open_tag) {
    return person.is_friend
      ? { action: 'none', note: 'you tagged them, open until they answer' }
      : { action: 'none', note: 'request sent' };
  }
  const mode = person.tag_mode ?? (person.is_friend ? 'direct' : 'request');
  if (mode === 'none') return { action: 'none', note: 'only takes tags from friends' };
  if (person.tagged_you) return { action: 'tag', note: 'tagged you · tag them back' };
  if (mode === 'direct') {
    return { action: 'tag', note: person.is_friend ? null : 'tagged straight away' };
  }
  // Accepting a tag request no longer makes you follow each other (owner, 2026-10-08).
  return { action: 'invite', note: 'sends a tag request' };
}

/** The low-pressure message that goes with an invite link. */
export function slotShareMessage(url: string, _code: string): string {
  return `I tagged you on Mahi. You’ll have 60 hours from when you join to post any workout back. We’ll keep each other going.\n${url}`;
}

/**
 * The words on every button that invites someone to Mahi: it says what it does (owner, 2026-10-10;
 * it was "Hold someone else accountable" from 2026-10-07). The same words as the share sheet's
 * title (`INVITE_A_FRIEND` in shareSheet.ts). One place, so it can be changed once.
 */
export const INVITE_BUTTON = 'Invite a friend';

/** The message with an invite for a mate (no tag behind it: nothing to answer). */
export function mateInviteMessage(url: string): string {
  return `Join me on Mahi so we hold each other accountable. We’ll follow each other when you join.\n${url}`;
}

/**
 * The line the setup's share-link screen opens the share sheet with (owner, 2026-12-13: "Bring
 * your mates, hold them accountable"): no tag behind it either, so nothing to answer.
 */
export function holdMeMessage(url: string): string {
  return `Hold me accountable: do your Mahi with me. We’ll follow each other when you join.\n${url}`;
}

/** A link that opens WhatsApp or Messages with the message already written. */
export function shareAppUrl(
  app: 'whatsapp' | 'messages',
  text: string,
  platform: 'ios' | 'android'
): string {
  const body = encodeURIComponent(text);
  if (app === 'whatsapp') return `whatsapp://send?text=${body}`;
  return platform === 'ios' ? `sms:&body=${body}` : `sms:?body=${body}`;
}

/**
 * Fresh server slots, plus any still being made on this phone. A read that left the server before
 * "shared" was saved still says "link ready": the share you just made wins.
 */
export function mergeSlots(server: TagSlot[], local: ScreenSlot[]): ScreenSlot[] {
  const known = new Set(server.map((s) => s.challenge_id));
  const sharedHere = new Set(local.filter((s) => s.state === 'shared').map((s) => s.challenge_id));
  return [
    ...server.map((s) =>
      s.state === 'link_ready' && sharedHere.has(s.challenge_id)
        ? { ...s, state: 'shared' as const }
        : s
    ),
    ...local.filter((s) => s.pending && !known.has(s.challenge_id)),
  ];
}

const SLOT_FALLBACK = 'Couldn’t do that. Try again.';

/** A server refusal, in plain words. */
export function slotErrorText(message: string): string {
  if (message.includes('too many open invites'))
    return 'Too many links and tag requests waiting. Take one back first.';
  if (message.includes('already friends')) return 'You’re friends already. Tag them instead.';
  if (message.includes('only takes tags from friends')) return 'They only take tags from friends.';
  if (message.includes('already invited')) return 'Tag request already sent.';
  if (message.includes('cannot invite that person')) return 'You can’t send them a tag request.';
  if (message.includes('no longer open')) return 'That link has ended.';
  if (message.includes('friends first')) return 'Tag your friends first.';
  if (message.includes('invite links are off')) return 'Links are off right now.';
  return SLOT_FALLBACK;
}

/** A refusal of an invite for a mate, in plain words (these can't be taken back, only used or run out). */
export function mateInviteErrorText(message: string): string {
  if (message.includes('too many open invites'))
    return 'Too many invites waiting. Try again when someone joins.';
  return slotErrorText(message);
}

/** True when a tag rule said no (a known refusal), so it isn't reported as a bug. */
export function isSlotRefusal(message: string): boolean {
  return slotErrorText(message) !== SLOT_FALLBACK;
}

/** How long an in-app invite stays open (app_config.invite_ttl). */
const INVITE_OPEN_MS = 7 * 24 * 60 * 60 * 1000;

/** Where an in-app invite is at, for the person invited (their notifications list). */
export function tagInviteState(
  row: {
    requested_at: string | null;
    accepted_at: string | null;
    declined_at: string | null;
    cancelled_at: string | null;
  },
  now: number
): 'open' | 'accepted' | 'declined' | 'ended' {
  if (row.accepted_at) return 'accepted';
  if (row.declined_at) return 'declined';
  if (row.cancelled_at) return 'ended';
  if (!row.requested_at || Date.parse(row.requested_at) + INVITE_OPEN_MS < now) return 'ended';
  return 'open';
}

/**
 * What to say when a post fails, whether to give the photos back so it can be posted again
 * (review, 2026-10-05: a refusal used to throw them away), and whether the server truly refused
 * it. Only a refusal (`refused`) means no post exists, so only then may the uploads be removed.
 * Anything else (a dropped connection) may have posted with the reply lost: the uploads stay and
 * the retry reuses the same post id, which the server answers with that same post. Only "no tag
 * to answer" can't be fixed from the preview.
 */
export function postRefusal(message: string): {
  text: string;
  keepPhotos: boolean;
  refused: boolean;
  report: boolean;
} {
  if (message.includes('reactive posting')) {
    return {
      text: 'Your tag has ended, so this can’t be posted. You can post again when a friend tags you.',
      keepPhotos: false,
      refused: true,
      report: false,
    };
  }
  if (message.includes('friends first')) {
    return {
      text: 'Tag your friends first. A link only fills a tag your friends can’t.',
      keepPhotos: true,
      refused: true,
      report: false,
    };
  }
  if (message.includes('no longer open')) {
    return {
      text: 'A link or tag request has ended. Check your tags and post again.',
      keepPhotos: true,
      refused: true,
      report: false,
    };
  }
  if (message.includes('tag')) {
    return {
      text: 'Your tags changed. Check them and post again.',
      keepPhotos: true,
      refused: true,
      report: false,
    };
  }
  return {
    text: 'Couldn’t post. Your photos are still here. Try again.',
    keepPhotos: true,
    refused: false,
    report: true,
  };
}
