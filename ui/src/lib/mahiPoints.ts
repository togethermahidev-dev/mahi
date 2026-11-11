/**
 * Mahi points (founder, 2026-10-02; core workflow, owner 2026-10-09): your first post and each
 * post that answers at least one tag earn 1 point; deleting a post takes back the point it
 * earned (unless a miss already reset you); missing a tag's 60 hours puts your points back to 0;
 * your best is never lowered. Not a streak
 * ("streaks are a daily thing") — the word streak is never shown. The server keeps the number in
 * profiles.streak_current / streak_highest and posts.streak_day (names kept for older apps).
 */
import { namesList } from './openTagsBanner';

/** "1 point", "12 points" (unknown reads as 0). */
export function pointsCount(points: number | null | undefined): string {
  const n = points ?? 0;
  return `${n} ${n === 1 ? 'point' : 'points'}`;
}

/**
 * The words beside a points number drawn on its own (the profile's rolling number): "Mahi point"
 * for one, "Mahi points" otherwise and while the number is unknown.
 */
export function mahiPointsWords(points: number | null | undefined): string {
  return `Mahi ${points === 1 ? 'point' : 'points'}`;
}

/** "1 Mahi point", "12 Mahi points" (unknown reads as 0): the one full wording for the points. */
export function mahiPointsCount(points: number | null | undefined): string {
  const n = points ?? 0;
  return `${n} ${mahiPointsWords(n)}`;
}

/**
 * The badge on a post (feed, full-screen post, profile grid): its poster's points after that post,
 * named in full so "12 points" can't be read as a score for the photo; nothing at 0.
 */
export function pointsBadgeText(points: number | null | undefined): string | null {
  return points && points > 0 ? mahiPointsCount(points) : null;
}

/** What VoiceOver reads for the profile's Points / Best pair. */
export function pointsStatsLabel(
  points: number | null | undefined,
  best: number | null | undefined
): string {
  return `${mahiPointsCount(points)}. Best, ${pointsCount(best)}.`;
}

/**
 * The number on the camera and profile: a dash until it has loaded, so a 0 never shows and then
 * changes (owner rule: never show data that then swaps).
 */
export function pointsValue(points: number | null | undefined): string {
  return points === null || points === undefined ? '–' : String(points);
}

/** Answers in a row without a miss that get their own toast line (what points count). */
const ROUND_NUMBERS = [5, 10, 25, 50, 100];
/** How close to your best (in points) before the toast counts down to beating it. */
const NEAR_BEST = 3;

/** "You tagged 3 friends", "You tagged 1 friend and 2 people by link"; null with no tags. */
function taggedLine({ friends, links }: { friends: number; links: number }): string | null {
  const byLink = `${links} ${links === 1 ? 'person' : 'people'} by link`;
  if (friends > 0) {
    const named = `${friends} ${friends === 1 ? 'friend' : 'friends'}`;
    return `You tagged ${links > 0 ? `${named} and ${byLink}` : named}.`;
  }
  return links > 0 ? `You tagged ${byLink}.` : null;
}

/**
 * Whether a post's points are a milestone the toast celebrates with its own line: the first point,
 * a new best, or 5 / 10 / 25 / 50 / 100 Mahi points without a miss (the first post earns one too). `points` is the total after the
 * post, `bestBefore` the best before it (null = unknown, as in `postedToast`). Felt as a small
 * success buzz (`postedMoments` in haptics.ts).
 */
export function pointsMilestone(points: number | null, bestBefore: number | null): boolean {
  if (points === null || bestBefore === null) return false;
  return points > bestBefore || ROUND_NUMBERS.includes(points);
}

/**
 * The toast after a post that gets no full-screen moment or +1 flight (in practice a retry the
 * server had already saved). A post that answers no tag opens the feed for 24 hours (#29) and says
 * who it tagged; one that answers at least one tag earns one point (#47), however many it answers.
 * `points` is the total after the post (null when the server sent none); `bestBefore` the best
 * before it. A miss puts points back to 0, so a fresh start shows as 1 with a best above 0
 * ("Welcome back"); round numbers and nearing the best get their own words.
 * No speed, no streak.
 */
export function postedToast({
  answered,
  points,
  bestBefore,
  tagged,
  late = false,
}: {
  answered: string[];
  points: number | null;
  bestBefore: number | null;
  /** What this post tagged: friends (in-app requests too) and people sent a link. */
  tagged?: { friends: number; links: number };
  /** A late post after a missed tag (owner, 2026-11-11): it earns no point. */
  late?: boolean;
}): string {
  if (answered.length === 0) {
    const line = tagged ? taggedLine(tagged) : null;
    const posted = late ? 'Posted late, so no point this time.' : 'Posted.';
    return `${posted}${line ? ` ${line}` : ''} Your feed is open for 24 hours.`;
  }
  const others = answered.length - 1;
  const more = others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : '';
  const who = `Answered @${answered[0]}${more}.`;
  if (points === null) return `${who} +1 Mahi point.`;
  if (bestBefore === 0 && points === 1) return `${who} You earned your first Mahi point.`;
  if (bestBefore === null) return `${who} +1 Mahi point. You have ${points}.`;
  if (points > bestBefore) return `${who} +1 Mahi point. New best: ${points}.`;
  // Back from a miss: a fresh start, without a reminder of what was lost.
  if (points === 1) return `${who} Welcome back. +1 Mahi point.`;
  if (ROUND_NUMBERS.includes(points)) {
    return `${who} +1 Mahi point. That’s ${points} Mahi points without a miss.`;
  }
  if (points === bestBefore) return `${who} +1 Mahi point. That’s your best again: ${points}.`;
  if (bestBefore - points <= NEAR_BEST) {
    return `${who} +1 Mahi point. ${bestBefore - points + 1} more to beat your best.`;
  }
  return `${who} +1 Mahi point. You have ${points}.`;
}

/**
 * Who a post just started 60 hours for: the named mates (or how many), then any links still to
 * send. null when it tagged nobody. The full-screen moment shows it, and so does the toast after
 * the +1 flight's card (walkthrough 2026-10-07), so an answer always says whose clock it started.
 */
export function taggedClockLine({
  friends,
  links,
  names = [],
}: {
  friends: number;
  links: number;
  names?: string[];
}): string | null {
  // A link's 60 hours only start once that mate joins, so links get their own line.
  const onClock =
    names.length > 0
      ? `${namesList(names)} now ${names.length === 1 ? 'has' : 'have'} 60 hours to answer you.`
      : friends > 0
        ? `Your ${friends} ${friends === 1 ? 'friend has' : 'friends have'} 60 hours to answer you.`
        : null;
  const line = [
    onClock,
    links > 0
      ? `Send your ${links} ${links === 1 ? 'link' : 'links'} next. Each friend gets 60 hours once they join.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');
  return line || null;
}

/** The first-point screen in the owner's words (core workflow step 14, 2026-10-09). */
export const FIRST_POINT_WORDS =
  'Your feed is now open! If you get tagged, you have 60 hours to reply with a Mahi of you exercising to get another point. Miss the 60 hours and your points go back to 0.';

/**
 * The points `delete_post` returns after taking back the point the post earned (core workflow
 * step 23, 20261009100000_first_post_tag_and_post_points). Null when the answer has none (an
 * older server) or it isn't two whole numbers from 0: then re-read the profile instead.
 */
export function pointsAfterDelete(
  data: unknown
): { streak_current: number; streak_highest: number } | null {
  const streak = (data as { streak?: unknown } | null)?.streak as
    { streak_current?: unknown; streak_highest?: unknown } | null | undefined;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  if (!streak || !whole(streak.streak_current) || !whole(streak.streak_highest)) return null;
  return { streak_current: streak.streak_current, streak_highest: streak.streak_highest };
}

/**
 * The full-screen moment after a post that earns a Mahi point (owner, 2026-10-07: "gamified, and
 * say what it means"). Every first post earns the first point (`20261007180000_first_post_point`),
 * and it teaches reactive posting; a later answer shows +1 and the total. null when no point was
 * earned (a post that answered nothing after the first).
 */
export function pointCelebration({
  answered,
  points,
  bestBefore,
  firstPost,
  tagged,
}: {
  /** Usernames whose tags this post answered. */
  answered: string[];
  /** Points after the post. */
  points: number;
  /** The best before the post. */
  bestBefore: number;
  /** This was the person's first ever post. */
  firstPost: boolean;
  /**
   * What this post tagged: mates on Mahi, and invite links still to send. `names`: the mates whose
   * 60 hours start now, named in the line (usability walkthrough, 2026-10-07).
   */
  tagged: { friends: number; links: number; names?: string[] };
}): { title: string; total: string; lines: string[] } | null {
  if (!firstPost && answered.length === 0) return null;
  const total = `You have ${mahiPointsCount(points)}.`;
  const others = answered.length - 1;
  const more = others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : '';
  const names = tagged.names ?? [];
  const mates = taggedClockLine(tagged) ?? '';

  if (firstPost) {
    const answeredLine = answered.length > 0 ? `You answered @${answered[0]}’s tag${more}.` : null;
    // Who it answered and who it tagged, then the owner's words (core workflow step 14), which
    // also say the feed is open (the toast that used to say so is replaced by this).
    const first = [answeredLine, mates].filter(Boolean).join(' ');
    return {
      title: 'Your first Mahi point!',
      total,
      lines: [...(first ? [first] : []), FIRST_POINT_WORDS],
    };
  }
  const keepGoing = 'Keep answering every tag to grow your points.';
  return {
    title: points > bestBefore ? `New best: ${points} Mahi points!` : '+1 Mahi point',
    total,
    lines: [
      `You answered @${answered[0]}${more}.`,
      ...(names.length > 0 && mates ? [mates] : []),
      points === 1 && bestBefore > 0 ? `Welcome back. ${keepGoing}` : keepGoing,
    ],
  };
}

/**
 * The full-screen moment on the next open after a miss (usability walkthrough, 2026-10-07), in
 * PointCelebration's style: whose tag, that the points are back to 0 and the best stays, and how
 * to start again. Shown once per miss (the `streak_lost` notification); the server only sends one
 * when there were points to lose.
 */
export function missMoment({
  tagger,
  best,
  canPostLate = false,
}: {
  tagger: string;
  best: number | null;
  /** Late posts are switched on: the way back is one late post (owner, 2026-11-11). */
  canPostLate?: boolean;
}): {
  title: string;
  total: string;
  lines: string[];
  badge: string;
  badgeLabel: string;
} {
  return {
    title: `You missed @${tagger}’s tag`,
    total: `Your points are back to 0. Your best${best && best > 0 ? ` of ${best}` : ''} stays.`,
    lines: [
      canPostLate
        ? 'You can still post late. It earns no point, then you wait for your next tag.'
        : 'Post when a friend tags you to start again.',
    ],
    badge: '0',
    badgeLabel: 'Mahi points back to 0',
  };
}

/** The points row on the camera's waiting card: "4 Mahi points · Best 6"; null until loaded. */
export function pointsRowText(points: number | null, best: number | null): string | null {
  if (points === null) return null;
  return `${mahiPointsCount(points)} · Best ${best ?? 0}`;
}

/**
 * The last three mates whose tags you answered, newest first, each once (the profile's points
 * card: your points are made of people). From your own posts' `response`, read fresh with them.
 */
export function lastAnsweredMates(
  posts: { created_at: string; response?: { tagger_username: string } | null }[]
): string[] {
  const names: string[] = [];
  const newestFirst = [...posts].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
  for (const p of newestFirst) {
    const name = p.response?.tagger_username;
    if (name && !names.includes(name)) names.push(name);
    if (names.length === 3) break;
  }
  return names;
}

/** "Your last answers: @sam, @jo and @al"; null before your first answer. */
export function answeredMatesLine(usernames: string[]): string | null {
  if (usernames.length === 0) return null;
  return `Your last ${usernames.length === 1 ? 'answer' : 'answers'}: ${namesList(usernames)}`;
}
