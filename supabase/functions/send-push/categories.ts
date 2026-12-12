// The buttons under a push: which set each kind of push gets, sent to Expo as `categoryId`.
//
// The phone registers the sets and their buttons (ui/src/lib/pushActions.ts, switch `push-actions`);
// ui/src/lib/__tests__/pushActions.test.ts checks both sides use the same ids. A phone without the
// set (older builds, switch off) shows the push as before, without buttons, so sending the id is
// always safe. Every button only opens a screen: none writes anything. Tests: categories_test.ts.

/** "Open camera": answer the tag now. */
const ANSWER = "mahi.answer";
/** "Post a workout": someone missed your tag, so tag them in your next post. */
const POST = "mahi.post";
/** "View profile": the person the push is about. */
const PERSON = "mahi.person";

const CATEGORY_BY_KIND: Record<string, string> = {
  tag: ANSWER,
  tag_reminder: ANSWER,
  feed_locked: ANSWER,
  feed_lock_warning: ANSWER,
  tag_missed: POST,
  follow: PERSON,
  follow_request: PERSON,
  follow_accepted: PERSON,
  invite_joined: PERSON,
  tag_answered: PERSON,
  tag_invite: PERSON,
  tag_invite_accepted: PERSON,
  like: PERSON,
  comment: PERSON,
  message: PERSON,
};

/** The button set for a push kind, or undefined for none. */
export function categoryFor(kind: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(CATEGORY_BY_KIND, kind)
    ? CATEGORY_BY_KIND[kind]
    : undefined;
}
