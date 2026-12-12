/**
 * Post and profile links: `https://togethermahi.com/p/<post id>` and
 * `https://togethermahi.com/u/<username>` (www too), and the app's own `mahi://p/…` and
 * `mahi://u/…` (the website's "Open in Mahi"). Invite links are inviteLink.ts's.
 *
 * A link only ever opens a screen: the post viewer or a profile. Whether the post can be seen is
 * the server's call (`can_view_post`, through the posts table's rule); nothing here writes.
 * Opened by src/hooks/useMahiLinks.ts.
 *
 * Pure and import-free so it runs under the node-only jest harness.
 * Tested in src/lib/__tests__/mahiLinks.test.ts.
 */

const SITE = 'https://togethermahi.com';

/**
 * The host must be followed straight away by `/`, so `togethermahi.com.evil.com`,
 * `togethermahi.com@evil.com` and other lookalikes never match. One path piece after /p/ or /u/,
 * then an optional slash, then nothing or a query or fragment.
 */
const PIECE = '(p|u)\\/([^/?#]+)\\/?(?:[?#]|$)';
const WEB_LINK = new RegExp(`^https?:\\/\\/(?:www\\.)?togethermahi\\.com\\/${PIECE}`, 'i');
const APP_LINK = new RegExp(`^mahi:\\/\\/\\/?${PIECE}`, 'i');

const POST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lower-case letters, numbers, dots and underscores, as the server keeps usernames. */
const USERNAME = /^[a-z0-9._]{1,30}$/;

export type MahiLink = { kind: 'post'; postId: string } | { kind: 'profile'; username: string };

/** The post or profile a link is for, or null when it isn't one of ours. */
export function parseMahiLink(url: string | null | undefined): MahiLink | null {
  if (!url) return null;
  const trimmed = url.trim();
  const match = WEB_LINK.exec(trimmed) ?? APP_LINK.exec(trimmed);
  if (!match) return null;

  let raw: string;
  try {
    raw = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (match[1].toLowerCase() === 'p') {
    return POST_ID.test(raw) ? { kind: 'post', postId: raw.toLowerCase() } : null;
  }
  const username = raw.replace(/^@/, '').toLowerCase();
  return USERNAME.test(username) ? { kind: 'profile', username } : null;
}

/** A universal link to a profile: installed phones open Mahi, the website covers everyone else. */
export function profileShareUrl(username: string): string {
  return `${SITE}/u/${encodeURIComponent(username)}`;
}

/** The website's own pages Settings and sign-up open: Terms, Privacy policy, Contact us. */
export function sitePageUrl(page: 'terms' | 'privacy' | 'support'): string {
  return `${SITE}/${page}`;
}

/** What Share profile sends: whose profile, then the link. */
export function profileShareMessage(username: string): string {
  return `Follow @${username} on Mahi:\n${profileShareUrl(username)}`;
}

/** What opening a link needs: the server's reads and the screens it may open. */
export type OpenLinkDeps = {
  myId: string | null;
  findPostOwner: (postId: string) => Promise<{ ownerId: string | null; error: Error | null }>;
  findProfileId: (username: string) => Promise<{ userId: string | null; error: Error | null }>;
  openPost: (ownerId: string, postId: string) => void;
  openProfile: (userId: string) => void;
  openOwnProfile: () => void;
  say: (text: string) => void;
};

export const LINK_TEXT = {
  postGone: 'This post isn’t available.',
  profileGone: 'This profile isn’t available.',
  failed: 'Couldn’t open that link. Try again.',
} as const;

/**
 * Opens what a link is for. Only reads, then opens a screen: a post the server won't show (or that
 * doesn't exist) and a username nobody has get the same plain line, so a link never tells anyone
 * more than they could already see.
 */
export async function openMahiLink(link: MahiLink, deps: OpenLinkDeps): Promise<void> {
  try {
    if (link.kind === 'post') {
      const { ownerId, error } = await deps.findPostOwner(link.postId);
      if (error) deps.say(LINK_TEXT.failed);
      else if (!ownerId) deps.say(LINK_TEXT.postGone);
      else deps.openPost(ownerId, link.postId);
      return;
    }
    const { userId, error } = await deps.findProfileId(link.username);
    if (error) deps.say(LINK_TEXT.failed);
    else if (!userId) deps.say(LINK_TEXT.profileGone);
    else if (userId === deps.myId) deps.openOwnProfile();
    else deps.openProfile(userId);
  } catch {
    deps.say(LINK_TEXT.failed);
  }
}
