/**
 * Tag-loop analytics.
 *
 * Every event here is sent *after the server confirms* the thing happened, so a failed post or
 * a refused claim never shows up as one. These are behaviour numbers, for funnels and drop-off.
 * The numbers of record — how many tags were answered, how many invites joined — come from the
 * `stats` views on the database, which can't be lost, duplicated, or sent twice from two phones.
 *
 * Keeping every key in one typed map stops the names drifting apart across call sites, the way
 * `FEATURE_FLAGS` does for flags. See docs/tag-loop-plan.md, Phase 8.
 */
import { posthog } from '@/lib/posthog';
import { APP_BUILD } from '@/lib/appBuild';
import { OTA_NUMBER } from '@/constants/ota';
import { identityStep } from '@/lib/analyticsIdentity';
import type { DeletionReasonCounted } from '@/lib/accountDeletion';
import type { UpdateStep } from '@/lib/otaUpdate';

export type TagLoopEvents = {
  /**
   * A post was saved, with its slots filled: the "post created" event. One per post, not one
   * per tag. `replayed` when the server handed back a post this phone had already made (a retry
   * after a dropped answer) — count unique `post_id`s and it can never be counted twice.
   */
  tag_sent: { post_id: string; tag_count: number; invite_count: number; replayed: boolean };
  /** A post answered someone's tag. One per tag answered; `post_id` is the answering post. */
  tag_answered: { tagger_id: string; seconds: number; post_id: string; replayed: boolean };
  /**
   * A deadline ran out — read off the notification the server sends to the tagger, as it
   * arrives, so once per missed tag; `stats.tags_daily` has the number of record.
   */
  tag_missed: { challenge_id: string | null };
  /** The person who missed the tag lost their Mahi points — their side of the same miss. */
  streak_lost: { challenge_id: string | null };
  /** An invite link actually went out (`via`: where; `copy`: copied from the share sheet). */
  invite_shared: {
    via?: 'whatsapp' | 'messages' | 'snapchat' | 'instagram' | 'more' | 'copy';
    challenge_id?: string;
  };
  /**
   * A post was shared from the share sheet. `via: 'mahi'`: sent to `friends` friends in their Mahi
   * chats, once the server confirmed. Otherwise a button on the bottom row was tapped (`copy`,
   * `whatsapp`, `messages`, `snapchat`, `instagram`, `more`) and `friends` is 0.
   */
  post_shared: { post_id: string; friends: number; via: string };
  /** An in-app invite went to someone on Mahi who isn't a friend yet (flag `tag-slots`). */
  tag_invite_sent: { challenge_id: string };
  /** Someone answered an in-app invite. */
  tag_invite_answered: { challenge_id: string; accepted: boolean };
  /** Mahi opened from an invite link (`cold`: the link started the app). Counts link opens. */
  invite_link_opened: { cold: boolean; signed_in: boolean };
  /** Mahi opened from a post or profile link (`cold`: the link started the app). */
  link_opened: { kind: 'post' | 'profile'; cold: boolean };
  /** Someone shared or copied the link to their own profile (`via`: share or copy). */
  profile_shared: { via: 'share' | 'copy' };
  /** Mahi took an invite the App Clip handed over: the clip's install funnel. */
  invite_clip_handover: { signed_in: boolean };
  /** A link was sent again from "Your invites", once the server took it (`kind`: mate or tag link). */
  invite_resent: { kind: 'mate' | 'tag' };
  /** A link was cancelled from "Your invites", once the server took it. */
  invite_cancelled: { kind: 'mate' | 'tag' };
  /** A mate circle on the tag step filled (`index` from 0): a friend tagged or a link added. */
  mate_circle_filled: { kind: 'friend' | 'link'; index: number };
  /** The phone's contacts question was answered on "Find friends in your contacts" (`granted`: allowed). */
  contacts_permission: { granted: boolean };
  /** A look through contacts came back: how many are on Mahi, out of how many contacts read. */
  contacts_matched: { count_on_mahi: number; count_total: number };
  /**
   * TEMPORARY (2026-10-10, remove once the numbers are read): how a sideways swipe that starts on
   * the camera ends. `result`: none (it never started) / activate / fail. `turned`: the page
   * changed. dx, dy in points from where the finger went down; `v` the release speed in points
   * per second. No personal data.
   */
  swipe_check: {
    by: 'page';
    result: string;
    /** The swipe really began after it decided to (false: something else took the touch). */
    started: boolean;
    turned: boolean;
    dx: number;
    dy: number;
    v: number;
    start_x: number;
  };
  /** Someone joined from a link: you follow each other, and a tag starts if one came with it. */
  invite_claimed: { inviter_id: string };
  /** The feed went from locked to open for this user. */
  feed_unlocked: Record<string, never>;
  /**
   * An over-the-air update moved on a step (src/hooks/useOtaUpdate.ts): `downloading` /
   * `applying` (the full screen or a restart), `ready` (offered, after `held_minutes` waiting for
   * a safe moment), `held`, `launch_quiet` (found mid-task, downloaded quietly), `launch_timeout`,
   * failures (`check_failed`, `download_failed`, `restart_failed`, `emergency_launch`) and
   * `server_required_none` (the server requires an update but none could be found: let in).
   * `required`: sent required, a roll back or required by the server; `by_server`: the server's
   * lowest update number made it required.
   */
  app_update: {
    step: UpdateStep;
    required?: boolean;
    by_server?: boolean;
    held_minutes?: number;
  };
  /** A push was tapped. */
  push_opened: { route: string };
  /** The notifications page was answered; `granted` is what the phone's own question got. */
  push_primer_answered: { choice: 'allow' | 'not_now'; granted: boolean };
  /** The feed's notifications banner's Turn on: 'settings' opens Settings, 'ask' the phone's question. */
  push_nudge: { action: 'settings' | 'ask' };

  // Core actions (founder metrics). Sent from the store, once the server has the row; the row's
  // id rides along so a duplicate can be spotted. Supabase stays the number of record.
  /** I now follow `target_id`; `friends` when they already followed me (a friendship formed). */
  user_followed: { target_id: string; friends: boolean };
  /** I stopped following `target_id`. */
  user_unfollowed: { target_id: string };
  /** My follow to a private `target_id` became a request (private accounts). */
  follow_requested: { target_id: string };
  /** I took back my waiting follow request to `target_id`. */
  follow_request_cancelled: { target_id: string };
  /** I answered a follow request to me (Confirm = `accepted`). */
  follow_request_answered: { accepted: boolean };
  /** My Controls changed; the values are what the server saved. */
  account_controls_changed: {
    is_private: boolean;
    posts_visibility: 'everyone' | 'followers' | 'friends';
    tag_permission: 'everyone' | 'approve' | 'friends';
  };
  /** I removed a follower; `tags_ended` open tags between us ended (they were a friend). */
  follower_removed: { tags_ended: number };
  /** A post went from not liked to liked by me. */
  post_liked: { post_id: string };
  /** A comment was saved. */
  comment_added: { comment_id: string; post_id: string };
  /** A message was saved; `first` when it started the conversation. */
  message_sent: { message_id: string; conversation_id: string; first: boolean };
  /** I reacted to a message with `emoji` (sent once the server has it; taking one off is not sent). */
  message_reacted: { emoji: string };
  /**
   * An account was deleted, once the server confirmed. `reason`: the quick pick, or `not_given`
   * from the one-step pop-up. `note_added`: they wrote their own words (the words stay on the
   * server). Sent only through `trackAccountDeleted`, with no link to the person.
   * `stats.account_deletions_daily` has the number of record.
   */
  account_deleted: { reason: DeletionReasonCounted; note_added: boolean };
};

/** Send one tag-loop event. Never throws: analytics must not break what the user just did. */
export function track<K extends keyof TagLoopEvents>(event: K, props: TagLoopEvents[K]): void {
  try {
    posthog.capture(event, props);
  } catch {
    // An analytics SDK that isn't ready is not worth a crash.
  }
}

/**
 * Count a deleted account (owner, 2026-10-13: "only keep what we are allowed"). Why someone left
 * is never tied to who left: PostHog forgets the account first, so the event goes out under a new
 * id with no person behind it, and forgets again after, so a later sign-in on this phone can't
 * pick the event up. Forgetting clears what rides on every event (the app update, no city or
 * postcode), so it goes on this event by hand and is put back for whatever the phone sends next.
 */
export function trackAccountDeleted(props: TagLoopEvents['account_deleted']): void {
  try {
    posthog.reset();
    posthog.capture('account_deleted', { ...appUpdateProperties(), ...props });
    posthog.reset();
    void posthog.register(appUpdateProperties()).catch(() => undefined);
  } catch {
    // Same as `track`: analytics never breaks what the person just did.
  }
}

/**
 * Keep PostHog's person equal to the signed-in Supabase account (see `analyticsIdentity.ts`).
 * Call on every auth change; it only acts when the account actually changed. Waits for PostHog
 * to load its saved ids first, so a cold start compares against this phone's real ids.
 */
export async function syncAnalyticsIdentity(user: { id: string } | null): Promise<void> {
  try {
    await posthog.ready();
    const step = identityStep(user?.id ?? null, posthog.getDistinctId(), posthog.getAnonymousId());
    if (step === 'reset' || step === 'reset_then_identify') posthog.reset();
    if (user && (step === 'identify' || step === 'reset_then_identify')) {
      // The account id only: no email or other personal details go to PostHog (docs/security.md).
      posthog.identify(user.id);
    }
    // Every event says which app update sent it (a reset clears this, so it's set each time).
    await posthog.register(appUpdateProperties());
  } catch {
    // Same as `track`: analytics never breaks signing in or out.
  }
}

/**
 * Sent with every event (owner, 2026-10-07): which build and OTA update the phone runs, as
 * `app_update` "12.30", so numbers can be checked per update and old updates told apart.
 */
export function appUpdateProperties(): {
  app_build: number | null;
  ota: number;
  app_update: string;
  $geoip_disable: true;
} {
  return {
    // No city or postcode worked out from the phone's network address (docs/security.md).
    $geoip_disable: true,
    app_build: APP_BUILD,
    ota: OTA_NUMBER,
    app_update: `${APP_BUILD ?? '?'}.${String(OTA_NUMBER).padStart(2, '0')}`,
  };
}
