/**
 * Invites straight to Snapchat and Instagram (switch `social-invites`, build 1.0.0+): the rules,
 * pure so they run under the node-only jest harness. The taps are in src/lib/inviteAMate.ts, the
 * native half in ui/modules/mahi-social-share. Decision #252.
 *
 * - Snapchat: Snap's Creative Kit for the web link (`snapchat.com/scan?attachmentUrl=…`). With
 *   Snapchat on the phone it opens Snapchat, which offers to put the invite link on a snap or send
 *   it in a chat. No app id, no SDK, the link is a real tappable link.
 * - Instagram has no way for an app to write a message for you. iPhone: Instagram's own story
 *   composer with a Mahi invite card (Meta's "Sharing to Stories"; needs a Meta app id), the link
 *   copied so it can be pasted into a link sticker. Android: Instagram's "send to" chat picker with
 *   the invite already written (a share aimed at Instagram only).
 * - Anything missing (no app id, an older build, the app not on the phone): the phone's share sheet.
 */
import { COLORS, SOCIAL_CARD } from '@/constants/tokens';
import { TYPOGRAPHY } from '@/constants/typography';
import { openRefusal } from '@/lib/shareSheet';

export type SocialApp = 'snapchat' | 'instagram';
export type SocialPath = 'snapchat-link' | 'instagram-story' | 'instagram-direct' | 'share-sheet';

/** Snapchat's own scheme: asking whether it opens says whether Snapchat is on the phone. */
export const SNAPCHAT_SCHEME = 'snapchat://';

/** Said once the story composer opens: the link is on the clipboard for a link sticker. */
export const INSTAGRAM_STORY_HINT = 'Link copied. In your story, add a link sticker and paste it.';

/** Snap's Creative Kit for the web: Snapchat opens with the invite link to attach to a snap. */
export function snapchatAttachUrl(link: string): string {
  return `https://snapchat.com/scan?attachmentUrl=${encodeURIComponent(link)}`;
}

/** Instagram's story composer; Meta asks for the app id as the source. */
export function instagramStoryUrl(metaAppId: string): string {
  return `instagram-stories://share?source_application=${encodeURIComponent(metaAppId.trim())}`;
}

/** Which way a tap on Snapchat or Instagram goes on this phone and build. */
export function socialInvitePath(
  app: SocialApp,
  ctx: { platform: 'ios' | 'android'; metaAppId: string | null; nativeShare: boolean }
): SocialPath {
  if (app === 'snapchat') return 'snapchat-link';
  if (!ctx.nativeShare) return 'share-sheet';
  if (ctx.platform === 'android') return 'instagram-direct';
  return ctx.metaAppId?.trim() ? 'instagram-story' : 'share-sheet';
}

/** What the phone draws for the story's invite card. */
export type StoryCard = {
  title: string;
  line: string;
  titleFont: string;
  lineFont: string;
  titleSize: number;
  lineSize: number;
  width: number;
  height: number;
  radius: number;
  padding: number;
  cardColor: string;
  textColor: string;
  topColor: string;
  bottomColor: string;
};

/** The invite card: "Join me on Mahi" and your @username (the website when it isn't known). */
export function storyCard(username: string | null | undefined): StoryCard {
  const name = username?.trim();
  return {
    title: 'Join me on Mahi',
    line: name ? `@${name}` : 'togethermahi.com',
    titleFont: TYPOGRAPHY.screenTitle.fontFamily,
    lineFont: TYPOGRAPHY.h2.fontFamily,
    titleSize: TYPOGRAPHY.screenTitle.fontSize,
    lineSize: TYPOGRAPHY.h2.fontSize,
    width: SOCIAL_CARD.width,
    height: SOCIAL_CARD.height,
    radius: SOCIAL_CARD.radius,
    padding: SOCIAL_CARD.padding,
    cardColor: COLORS.white,
    textColor: COLORS.offBlack,
    topColor: COLORS.accent,
    bottomColor: COLORS.accentText,
  };
}

/** What a tap needs from the phone, handed in so the rules stay testable. */
export type SocialDeps = {
  platform: 'ios' | 'android';
  metaAppId: string | null;
  username: string | null;
  /** The invite's words with the link, for a chat (Android's Instagram). */
  message: string;
  native: {
    shareInstagramStory(url: string, link: string, card: StoryCard): Promise<boolean>;
    shareInstagramDirect(text: string): Promise<boolean>;
  } | null;
  canOpen(url: string): Promise<boolean>;
  open(url: string): Promise<void>;
  /** The phone's share sheet; true when the link went somewhere. */
  shareSheet(): Promise<boolean>;
  /** A refusal worth seeing, with the phone's reason only (never the link). */
  report(reason: string, app: SocialApp): void;
};

/**
 * A tap on Snapchat or Instagram: that app's own screen when it can open, else the phone's share
 * sheet. `went`: it opened somewhere (an app opening counts, as WhatsApp's does); `path`: the way
 * it actually went.
 */
export async function sendSocialInvite(
  app: SocialApp,
  link: string,
  deps: SocialDeps
): Promise<{ went: boolean; path: SocialPath }> {
  const path = socialInvitePath(app, {
    platform: deps.platform,
    metaAppId: deps.metaAppId,
    nativeShare: deps.native != null,
  });
  const sheet = async () => ({ went: await deps.shareSheet(), path: 'share-sheet' as const });
  try {
    if (path === 'snapchat-link') {
      if (!(await deps.canOpen(SNAPCHAT_SCHEME))) return sheet();
      await deps.open(snapchatAttachUrl(link));
      return { went: true, path };
    }
    if (path === 'instagram-story' && deps.native && deps.metaAppId) {
      const opened = await deps.native.shareInstagramStory(
        instagramStoryUrl(deps.metaAppId),
        link,
        storyCard(deps.username)
      );
      return opened ? { went: true, path } : sheet();
    }
    if (path === 'instagram-direct' && deps.native) {
      const opened = await deps.native.shareInstagramDirect(deps.message);
      return opened ? { went: true, path } : sheet();
    }
  } catch (e) {
    deps.report(openRefusal(e), app);
  }
  return sheet();
}
