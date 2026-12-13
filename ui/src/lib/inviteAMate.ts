/**
 * "Invite a friend" (owner, 2026-10-07; "mate" became "friend" on 2026-10-10, the names in the
 * code stay), one flow for every place that offers it (your profile's round button, the camera's
 * no-tag card, the empty "Your invites" list): a link with no tag behind it is made on tap, then
 * the phone's share sheet opens with it. Joining from it makes you follow each other.
 *
 * Every place a link is sent from says where it went once it really went (`noteInviteSent`), so
 * "Your invites" can say who and how ("Sent to Sam", "Shared on WhatsApp").
 */
import { Linking, Platform, Share } from 'react-native';
import { makeMateInvite, type MateInvite } from '@/api/tagSlots';
import { discardUnsentInvite, recordInviteSent } from '@/api/invites';
import { isSlotRefusal, mateInviteErrorText, mateInviteMessage, shareAppUrl } from '@/lib/tagSlots';
import { smsInviteUrl } from '@/lib/contactMatch';
import { copyLink } from '@/lib/copyLink';
import { openRefusal, type ShareSheetTarget } from '@/lib/shareSheet';
import type { InviteVia, ResendPlace } from '@/lib/myInvites';
import { track } from '@/lib/analytics';
import { reportError } from '@/lib/sentry';
import { useToastStore } from '@/store/toastStore';
import { useUserStore } from '@/store/userStore';
import { inviteUrl } from '@/lib/inviteLink';
import { env } from '@/lib/env';
import { loadSocialShare } from '@/lib/socialShareModule';
import { INSTAGRAM_STORY_HINT, sendSocialInvite, type SocialApp } from '@/lib/socialInvite';

/**
 * The link to send: your username, then the invite's code (`togethermahi.com/i/joe/K7M2QX`), so
 * nobody sees a long key that looks like an account number. The server's link when either is
 * missing.
 */
export function sendableUrl<U extends string | null>(link: { url: U; code: string | null }): string | U {
  return inviteUrl(useUserStore.getState().profile?.username, link.code) ?? link.url;
}

/**
 * A copied invite link stays on this phone only and is gone from the clipboard after a day (iPhone):
 * it is meant for a chat now, and the link itself runs out.
 */
const INVITE_COPY_KEPT_MS = 24 * 60 * 60 * 1000;

/** The longest name the server keeps with a link. */
const MAX_NAME = 60;

/**
 * A link went out: tell the server how, and to whom when known. Runs in the background: the
 * share already happened, so a failure is reported and nothing is shown.
 */
export function noteInviteSent(
  token: string | null | undefined,
  via: InviteVia,
  toName: string | null = null,
  toPhone: string | null = null
): void {
  if (!token) return;
  // A contact with no name is listed by its number: that's not a name.
  const name = toName && !/^[+0-9()\s.-]+$/.test(toName) ? toName.trim().slice(0, MAX_NAME) : null;
  void recordInviteSent(token, via, name, toPhone).then(({ error }) => {
    if (error) {
      reportError(error, {
        flow: 'invites',
        action: 'recordInviteSent',
        level: 'warning',
        extra: { rpc: 'record_invite_sent', via },
      });
    }
  });
}

/**
 * Opens the share sheet with a link and `message`'s words around it. True when it went somewhere.
 * Says so when sharing couldn't open. `record: false`: nothing is counted or recorded and the
 * answer is false (Android, where a dismissed sheet also says it shared).
 */
export async function shareMateLink(
  link: MateInvite,
  action: string,
  message: (url: string) => string = mateInviteMessage,
  { record = true }: { record?: boolean } = {}
): Promise<boolean> {
  try {
    const result = await Share.share({ message: message(sendableUrl(link)) });
    if (result.action !== Share.sharedAction) return false;
    // Android's sheet says "shared" even when it was dismissed: a caller that can't know asks for
    // nothing to be counted or recorded, and is told it didn't go.
    if (!record) return false;
    track('invite_shared', { via: 'more' });
    noteInviteSent(link.token, 'share');
    return true;
  } catch (e) {
    reportError(e, { flow: 'invites', action });
    useToastStore.getState().show('Couldn’t open sharing. Try again.');
    return false;
  }
}

/**
 * Send a link again to the same place it went before: WhatsApp, a text (to the same number when
 * known), or the share sheet. WhatsApp or Messages missing on this phone: the share sheet instead.
 * True when it went somewhere; the send is recorded the way it actually went.
 */
export async function sendLinkTo(
  link: MateInvite,
  place: ResendPlace,
  action: string
): Promise<boolean> {
  const message = mateInviteMessage(sendableUrl(link));
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  if (place.open !== 'share') {
    const url =
      place.open === 'whatsapp'
        ? shareAppUrl('whatsapp', message, platform)
        : place.toPhone
          ? smsInviteUrl(place.toPhone, message, platform)
          : shareAppUrl('messages', message, platform);
    try {
      await Linking.openURL(url);
      track('invite_shared', { via: place.open === 'whatsapp' ? 'whatsapp' : 'messages' });
      noteInviteSent(link.token, place.via, place.toName, place.toPhone);
      return true;
    } catch (e) {
      // The phone wouldn't open it (usually the app isn't on this phone): the share sheet below.
      // Reported with the phone's own reason, so a refusal that isn't "not installed" can be seen
      // (owner, 2026-10-10: every button brought up the phone's sheet).
      reportError(new Error(`Share app would not open: ${openRefusal(e)}`), {
        flow: 'invites',
        action: 'openShareApp',
        level: 'warning',
        extra: { app: place.open, scheme: url.split(':')[0] },
      });
    }
  }
  return shareMateLink(link, action);
}

/**
 * One round button on the share sheet, for an invite link. Copy link copies it; WhatsApp and
 * Messages open with the invite already written (the share sheet when that app isn't on the
 * phone); Snapchat and Instagram open their own screens (decision #253, switch `social-invites`);
 * "Share to…" opens the phone's share sheet. True
 * when the link went somewhere; where it went is recorded for "Your invites".
 */
export async function sendMateLinkVia(
  link: MateInvite,
  target: ShareSheetTarget
): Promise<boolean> {
  const action = 'shareMateInvite';
  if (target === 'copy') {
    const copied = copyLink(sendableUrl(link), { expiresInMs: INVITE_COPY_KEPT_MS });
    if (copied) {
      track('invite_shared', { via: 'copy' });
      noteInviteSent(link.token, 'copy');
    }
    useToastStore.getState().show(copied ? 'Link copied' : 'Couldn’t copy the link. Try again.');
    return copied;
  }
  const none = { toName: null, toPhone: null };
  if (target === 'whatsapp') {
    return sendLinkTo(link, { open: 'whatsapp', via: 'whatsapp', ...none }, action);
  }
  if (target === 'messages') {
    return sendLinkTo(link, { open: 'sms', via: 'messages', ...none }, action);
  }
  if (target === 'snapchat' || target === 'instagram') return sendSocialLink(link, target);
  return shareMateLink(link, action);
}

/**
 * Snapchat or Instagram (switch `social-invites`): that app's own screen, else the phone's share
 * sheet (rules in src/lib/socialInvite.ts). The send is recorded as a share, as the share sheet's.
 */
async function sendSocialLink(link: MateInvite, app: SocialApp): Promise<boolean> {
  const url = sendableUrl(link);
  const { went, path } = await sendSocialInvite(app, url, {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    metaAppId: env.metaAppId,
    username: useUserStore.getState().profile?.username ?? null,
    message: mateInviteMessage(url),
    native: loadSocialShare(),
    canOpen: (scheme) => Linking.canOpenURL(scheme),
    open: (to) => Linking.openURL(to),
    // Records and tracks itself.
    shareSheet: () => shareMateLink(link, 'shareMateInvite'),
    report: (reason, from) =>
      reportError(new Error(`Share app would not open: ${reason}`), {
        flow: 'invites',
        action: 'openShareApp',
        level: 'warning',
        extra: { app: from },
      }),
  });
  if (!went || path === 'share-sheet') return went;
  track('invite_shared', { via: app });
  noteInviteSent(link.token, 'share');
  if (path === 'instagram-story') useToastStore.getState().show(INSTAGRAM_STORY_HINT);
  return true;
}

/**
 * A link made on tap that never went anywhere (the share sheet or the messages app was closed or
 * couldn't open) is taken back on the server, so no "Waiting" invite appears that nobody got
 * (owner, 2026-10-07). Runs in the background; a failure is reported and nothing is shown.
 * Android's share sheet always says it shared, so there the link stays.
 */
export function discardUnsentLink(token: string | null | undefined): void {
  if (!token) return;
  void discardUnsentInvite(token).then(({ error }) => {
    if (error) {
      reportError(error, {
        flow: 'invites',
        action: 'discardUnsentInvite',
        level: 'warning',
        extra: { rpc: 'discard_unsent_invite' },
      });
    }
  });
}

/** Make a link for a mate (no tag behind it). Null, with a toast saying why, when it couldn't. */
export async function makeMateLink(): Promise<MateInvite | null> {
  const { data, error } = await makeMateInvite();
  if (error || !data) {
    const message = error?.message ?? '';
    if (!isSlotRefusal(message)) {
      reportError(error ?? new Error('make_mate_invite returned no data'), {
        flow: 'invites',
        action: 'makeMateInvite',
        extra: { rpc: 'make_mate_invite' },
      });
    }
    useToastStore.getState().show(mateInviteErrorText(message));
    return null;
  }
  return data;
}
