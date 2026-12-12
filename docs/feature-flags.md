# Feature Flags (PostHog)

New features ship behind a PostHog feature flag, so one can be flipped off or rolled out gradually, and so
each goal in the loop ([HANDOVER §4](./HANDOVER.md#4-the-goal-loop-goal-driven-development-process)) ships
behind a flag that's already live. Only keys that code reads stay in the registry; a shipped surface with no
flag is simply on.

**New features ship switched on (owner, 2026-12-12: "Stop switching things off — everything switched on").**
A new switch is created in PostHog **on at 100%** when its code lands, and it reads as on while flags load.
It stays off only if the owner says so, or if it needs something not live yet (then it is turned on the
moment that thing is live).

**State in PostHog (checked and changed 2026-12-12, project 130791):**
- **On at 100%:** every switch the code reads, except the six below. Turned on that day: `video-posts`,
  `siri-shortcuts`, `spotlight`, `control-post-workout`, `live-activity`; created on: `push-core`,
  `social-invites`, `recent-searches`, `push-actions`, `profile-links`, `quick-actions`.
- **Off, owner's choice:** `auth-google-signin`, `auth-apple-signin`.
- **Off, account not set up:** `purchases` (RevenueCat), `identity-verification` (Didit).
- **Created at 100% but switched off until the owner's database push:** `late-posts`, `quiet-posts` (their
  server rules, migrations `20261111*`, must be live first). Turn both on straight after the push.
- `feed-rows` is still in PostHog, off; no code reads it since 2026-10-15 (safe to delete).
- Features that need the 1.0.0 build (`social-invites`, `push-actions`, `profile-links` sharing, quick
  actions) show only on that build; older builds never read those keys. `recent-searches` needs migration
  `20261212100800` live, and `profile-links` needs the website's `/u/` page deployed, both before the build.

**History — state in PostHog (checked 2026-10-01):** 14 of the 15 keys exist, all active at **100% for everyone**.
The seven added 2026-10-01 (`onboarding-welcome-cards`, `feed-lock-explainer`, `nav-rail-morph`,
`camera-pip-guide`, `tags-invite-step`, `auth-password-reset`, `account-delete`) and four that had never
been created (`nav-glass-rail`, `invite-links`, `tag-challenges`, `mahi-points`) were created that day.
Since 2026-10-07 the code no longer reads twelve of these (see
[Removed from code 2026-10-07](#removed-from-code-2026-10-07)), and since 2026-10-15 twenty more are gone
(see [Removed from code 2026-10-15](#removed-from-code-2026-10-15)).
**`push-core` is deliberately not created** (checked 2026-10-02), and since 2026-10-02 it is a
default-off flag, so it reads as off — even while flags load — until push notifications are set up on
the server and the owner creates it (steps in
[go-live-runbook.md](./go-live-runbook.md#switching-push-notifications-on)), on for everyone at 100%
(never for one account first, owner 2026-10-07).
**`video-posts` (added 2026-10-02) is a default-off flag:** the owner wants it OFF for everyone.
Create it in PostHog **switched off** (or at 0%); it reads as off until PostHog says true.
**`camera-tap-focus` (added 2026-10-02) is default-off too:** it needs build 11; it exists in PostHog
**switched off** — turn it on only once build 11 is on the phones (build 10 ignores it either way).
(`ios-sf-symbols` was its twin until 2026-10-15; see the removed list.)
**`identity-verification` and `purchases` (added 2026-10-02) are default off too:** dormant until Didit and
RevenueCat are set up (owner steps in [HANDOVER.md](./HANDOVER.md)). Both exist in PostHog **switched off**.
**`mahi-points` was removed 2026-10-02** (decision #50): Mahi points are the core counter and always show.
No code reads it any more, and it was deleted from PostHog the same day, after OTA 10.26 went out (a phone
still on an older update hides points for one launch, until 10.26 loads).

PostHog project: **EU region, `project_id=130791`**.

## Reading a flag in the app

```ts
import { useFeatureFlag } from '@/hooks/useFeatureFlag';

const videoOn = useFeatureFlag('video-posts');
if (!videoOn) return null;
```

- Keys are the typed `FeatureFlag` union in [`ui/src/lib/featureFlags.ts`](../ui/src/lib/featureFlags.ts) — the single
  source of truth. Add a key there when you add a flag in PostHog.
- The hook is a thin `useSyncExternalStore` wrapper over the shared `posthog` singleton (no `PostHogProvider`),
  re-rendering whenever flags (re)load. `App.tsx` calls `posthog.reloadFeatureFlagsAsync()` after `identify`, and
  `posthog.reset()` on sign-out clears flags (so no sign-out reset wiring is needed — guardrail #6 is satisfied).
- **Default-on:** `resolveFlag` returns `true` when PostHog isn't configured (no key) or while flags haven't
  loaded yet, so a feature is never hidden by analytics being slow or absent. Only an explicit `false` hides it.
  **But a key that doesn't exist in PostHog reads as OFF once flags have loaded** (the SDK returns `false` for
  a missing key). So every new flag must be created in PostHog, at 100%, before the update that uses it ships —
  found 2026-10-01, when seven new features stayed hidden on the test phones until their flags were created.
  This pure logic is unit-tested in [`ui/src/lib/__tests__/featureFlags.test.ts`](../ui/src/lib/__tests__/featureFlags.test.ts).
- **Default-off flags** (`DEFAULT_OFF_FLAGS` in `featureFlags.ts`, since 2026-12-12 only `identity-verification`,
  `purchases`, `auth-google-signin`, `auth-apple-signin`, `late-posts` and `quiet-posts`): off while flags load,
  off with no PostHog key, off when missing from PostHog — on only when PostHog returns `true`. Only for a
  switch the owner keeps off or one that needs something not live yet; take `late-posts` and `quiet-posts` off
  this list once their server rules are live. Every other switch is default-on.

## The flags

19 keys, every one read by code. (Suggested follows have no flag: they are always on. Nor do the 12.12 additions — message requests, caption edits, shared post links and the crew strip are standard for everyone. Nor do the twelve switches removed on 2026-10-07 — see [Removed from code 2026-10-07](#removed-from-code-2026-10-07) — nor `feed-rows` and the twenty switches made standard on 2026-10-15 — see [Removed from code 2026-10-15](#removed-from-code-2026-10-15).)

**Tag loop** (keys map to [tag-loop-plan.md](./tag-loop-plan.md) phases; they hide UI only — server rules
are switched in the `app_config` table):
`push-core` (**default on in code, created on at 100% in PostHog 2026-12-12**. On: the last onboarding page, once per device, after the
welcome cards and the private-or-public page, before the camera asks for anything — "Don't miss your tag 🔔",
"Turn on notifications so you know when a mate tags you.", with Turn on (brings up the phone's own
question) and Not now (words owner 2026-10-09; Android's back button counts as Not now). After Not now, or
"Don't allow" on the phone's question, a banner sits at the top of the feed, tag or no tag: "🔕 You won't
know when you're tagged and could miss the deadline." with Turn on, which brings up the phone's question if
it has never asked, else opens Mahi in the phone's Settings. It goes once notifications are on. Works on
build 10; needs `send-push` live to be worth switching on. The server queues pushes whether it is on or
off. Off = nobody is asked and no banner; phones that already allowed still register.)
`tag-slots`: removed 2026-10-09 (decision #167). The slot tag screen is now how every first post (1 mate) and answer (3 friends) is tagged.
**Lock screen and widget:** `live-activity` (**default off** since 2026-10-08, held back until the owner
releases it; off in PostHog; needs build 13, which carries `expo-widgets`). On: while you have a tag to answer, a Live
Activity on the lock screen and in the Dynamic Island says "@sam is waiting on you", "Answer with any
workout" and counts down to the tag's deadline with Apple's own timer (ticks with Mahi closed); several tags
show the soonest and "+2 more"; from the 6-hour mark the countdown turns to the warning colour. It starts when
Mahi sees an open tag, updates when tags change, and ends when they're answered or over and on sign-out; one
swiped away stays away until a different tag is the soonest. The Mahi home-screen widget (small and medium)
shows the same, or "Waiting for a mate to tag you" with your Mahi points and best; it moves on by itself at
each 6-hour mark and deadline. A tap on either opens the camera. Only the username and points leave the app.
Logic in [`ui/src/lib/liveTag.ts`](../ui/src/lib/liveTag.ts). On builds 10–12 and Android it does nothing.
Off = no Live Activity, and the widget says "Open Mahi to see your tags".

**Camera:** `camera-tap-focus` (**default off**; needs build 11). On: one tap on the live camera focuses and sets the
exposure there, with a small yellow square at the tap that settles and fades (Reduce Motion: it only
appears and fades). Two taps still switch camera; with this on, a single tap waits 0.28 s to tell them
apart. Moving the phone (a new scene) goes back to normal autofocus. iPhone only; Android and build 10
(which OTA updates also reach) have no native focus point, so there it reads as off whatever the switch
says. Native side: the `focusAt` patch to expo-camera in `patches/expo-camera.patch`. Off = no tap to
focus, and the double tap to switch camera is exactly as before.)

**Posts:** `video-posts` (**default off**; owner: off for everyone). On: each of a post's two shots can be a
photo or a video of up to 15 seconds — a Photo / Video switch by the shutter, and press and hold the shutter
to record (tap still takes a photo; letting go or 15 seconds stops). The microphone is asked for only the
first time someone records. Videos in the feed, the small window, the post viewer and the preview play muted
and looping while on screen, with a "Turn sound on" / "Turn sound off" button; the profile grid marks video
posts with a video icon. Needs the `expo-video` native module (a new native build) and migration
`20261002100000_video_posts`. On a build without the native module (build 10) it reads as off. Off = today's
photo-only camera exactly, and the app never asks for the microphone.)

**Reports:** no switch since 2026-10-06 (owner): standard for everyone. `content-reports` was deleted from PostHog on 2026-10-07. A '…'
button on every post (feed and post viewer) and every comment opens the phone's own menu — Report on
other people's posts and comments (a list of reasons, then "Thanks. We'll take a look."). Your own posts
and comments show no '…' yet (no delete in the app, no clipboard package). Needs migration `20261006100000_moderation`; without it a
report says "Couldn't send your report. Try again." Off = no '…' on posts and comments; the profile's
report keeps working.

**Hold to preview:** no switch since 2026-10-06 (owner): standard on every iPhone build that has @expo/ui. `context-menu-preview` was deleted from PostHog on 2026-10-07 (was: iPhone only; needs build 11, which carries
`@expo/ui`). On: press and hold and the content pops out over a blurred background with a short menu
below (Apple's own context menu). Profile grid squares: the post's photo, with Open, Like / Unlike and
Share (Share sends the photo itself — post links expire within the hour — fetched to the phone only
for the share sheet and deleted when it closes). A tap still opens the post viewer; locked squares
don't pop. Messages rows: the latest six messages in that chat, read fresh from the server each time
it opens (a spinner first, nothing kept on the phone, and peeking doesn't mark them read), with Open and,
while the chat is unread, Mark as read (no Mute: the server has none). Feed posts and the post viewer
(owner: this REPLACES hold to view): the post's photo pops out with Like / Unlike, Comment, Share and
View profile; a double tap still likes, the small photo still drags, and holding the like / comment
column does nothing new. VoiceOver: the same choices are actions on the square, row or post. On build
10 or Android it reads as off. Off = today's grid, Messages list and hold to view exactly.

**Identity checks and purchases** (dormant in build 11 — [architecture.md](./architecture.md#identity-checks-and-purchases-dormant)):
`identity-verification` (**default off**; a Didit identity check: the server starts a session, Didit's own
screens check an ID document and a selfie, the result arrives at the server and is read fresh from it. No
screen uses it yet. Needs the Didit native module (build 11), functions `didit-session` and `didit-webhook`,
their secrets and migration `20261002150000_identity_verifications`. On a build without Didit it reads as off.)
`purchases` (**default off**; in-app purchases through RevenueCat: offering, entitlement check, purchase,
restore and RevenueCat's paywall. No screen uses it yet. Needs the RevenueCat native modules (build 11) and
`EXPO_PUBLIC_REVENUECAT_IOS_KEY` in the lane. On a build without RevenueCat, or with no key, it reads as off
and RevenueCat is never started.)

**Sign in with Apple**: `auth-apple-signin` (**default off** since 2026-10-08; not released yet, see below). Shows Apple's
own button on the welcome screen on iPhones with build 13+ (the `expo-apple-authentication` native module)
where Apple says sign-in works; off hides it. Builds 10–12, Android and the web never show it. In PostHog
it is off (2026-10-08) until the owner releases it.

**Google sign-in**: `auth-google-signin` (**default off**; not released yet, owner 2026-10-15). Shows the
"Continue with Google" pill on the welcome screen on iPhones with build 14+ (the
`@react-native-google-signin/google-signin` native module); tapping it opens Google's sheet and signs in
to Supabase with Google's token. A new account then goes through the same profile steps as a new Apple
account. Builds 10–13, Android and the web never show it, whatever the switch says. At 0% in PostHog
(checked 2026-10-07). **Before switching it on** (owner, once build 14 is out), in this order:
1. Supabase → Authentication → Sign In / Providers → Google: enable it. Client IDs (comma-separated, web
   first): `951153820499-isrnj5u7e3liq877c0ts761lbpktrodt.apps.googleusercontent.com,951153820499-2ci6or7hpikj9ga6cfv8ajt8vs488dgf.apps.googleusercontent.com`.
   Client Secret: the Web client's secret (from Google Cloud; type it in yourself). Turn **Skip nonce check**
   on (needed for iPhone sign-in; see `docs/integrations.md`). Save.
2. Google Auth Platform → Audience → Publish app (out of Testing, so anyone can sign in).
3. PostHog: `auth-google-signin` to 100%. No new build or update needed.

## Build 13 native features: off switches (owner, 2026-10-07)

The owner asked for a way to turn off every new native feature. They are not rollouts: never on for one
account first. Once a feature is proven on phones, the removal rule applies as usual: take the switch out
of the code, then delete it in PostHog. Fifteen of them were made standard on 2026-10-15 (see
[Removed from code 2026-10-15](#removed-from-code-2026-10-15)); the five below are what is left.

| Switch | What it turns off |
|---|---|
| `live-activity` | A mate's tag on the lock screen, Dynamic Island and home-screen widget |
| `control-post-workout` | The Control Centre and lock screen "Post a workout" control |
| `spotlight` | Mahi's actions in Spotlight |
| `siri-shortcuts` | Mahi's Siri and Shortcuts actions |
| `auth-apple-signin` | Sign in with Apple (already existed) |

**Released 2026-12-12** (owner: "everything switched on"): `live-activity`, `control-post-workout`, `siri-shortcuts` and
`spotlight` are now default on in code and on at 100% in PostHog; `auth-apple-signin` stays off (owner's choice).
History — **held back, not released yet (owner, 2026-10-08).** Five of these were **default off** in code and turned
off in PostHog: `auth-apple-signin`, `live-activity`, `control-post-workout`, `siri-shortcuts`, `spotlight`.
(The widget's tagger photo and background refresh have no switch since 2026-10-15; with `live-activity` off they have nothing to show.) They stay off while flags load and on a build with
no PostHog key; only PostHog saying true turns one on. The iPhone side (Control Centre button, Siri) also
reads a switch the app hasn't written yet as off. What a switch can't hide, because Apple lists it from the
build itself: the Mahi widget in the widget gallery, the "Post a workout" button in the Control Centre
gallery (it reads "Open Mahi"), and the Siri phrases in the Shortcuts app (each just opens Mahi).

**Build 13 native extras** (owner, 2026-10-07). `control-post-workout`, `spotlight` and
`siri-shortcuts` were held back (owner, 2026-10-08) and are on since 2026-12-12. Builds 10–12 don't have the native parts, so the switches do nothing there.
- `control-post-workout`: "Post a workout" in Control Centre, on the lock screen or on the Action button
  (iOS 18+). On: a tap opens Mahi on the camera. Off: the app writes the switch to the App Group, the
  button then reads "Open Mahi", and a tap just opens Mahi where it was.
- `spotlight`: Spotlight offers "Post a workout", "Your invites" and "Find friends in your contacts" (the app's own
  actions; nothing about the person is indexed). On: the app puts them in the phone's index at launch; a
  tap opens the camera, or the invites list / Find friends in your contacts over the Camera page. Off: the app takes
  them out of the index at its next launch; a tap on one still showing just opens Mahi.
  `mahi://invites` and `mahi://find-mates` also work as plain links, with no switch.
- `siri-shortcuts`: App Shortcuts, ready in Siri, the Shortcuts app and Spotlight with nothing to set
  up — "Post a workout in Mahi", "Open my invites in Mahi", "Find friends on Mahi". On: each opens
  Mahi on the camera, the invites list or Find friends in your contacts. Off: they still show (Apple lists them from
  the build), but each just opens Mahi; the app writes the switch to the App Group so the intent leaves
  nothing to act on.

## Removed from code 2026-10-07

These twelve were on at 100% for everyone since about 2026-10-01. The owner made them standard on
2026-10-07: the code no longer reads them and always behaves as they did when on (OTA 12.24).
**Deleted from PostHog on 2026-10-07** (owner's go, once their phone had 12.24). A phone still on an
older update reads them as off until it loads 12.24, since a key missing from PostHog reads as off.

- `notifications-core` — the bell in the header and the notifications list.
- `tag-challenges` — the camera's open-tags banner.
- `invite-links` — invite a slot from the tag sheet and share the links after posting.
- `feed-lock-explainer` — the locked feed says who tagged you and how long you have to answer; the open
  feed shows a live countdown to when it locks.
- `tags-invite-step` — when friends can't fill a post's tag slots, the tag sheet leads with "Invite N
  friends to post"; after posting, a list of the invite links shows which are sent and lets each be sent
  again.
- `camera-pip-guide` — the small window on the live camera says what comes second, then shows the first
  photo while the camera switches.
- `comment-likes` — a heart and a count on each comment; tap the count to see who liked it.
- `nav-glass-rail` — the glass rail on the Camera's left and the glass bar along the bottom of the other
  pages, on builds without the phone's own tab bar (the tab bar takes its place where there is one).
- `nav-rail-morph` — the rail as one floating pill with a sliding selector; hold and drag to switch.
- `onboarding-welcome-cards` — the one-time three-card welcome, and Settings → Help to see it again.
- `auth-password-reset` — "Forgot password?" on the log-in sheet.
- `account-delete` — Settings → Security and privacy → "Delete account".

## Removed from code 2026-10-15

- `feed-rows` — the feed as Messages-sized rows (on) or full-screen posts (off, for everyone since
  2026-10-09). The owner removed the rows for good on 2026-10-15: the feed is only the full-screen one,
  one post per screen, as everyone already had it. **Delete it in PostHog once every phone has the
  update that removes it** (a phone on an older update reads the missing key as off, which is the
  full-screen feed, so deleting it early changes nothing for them).

**Twenty switches made standard, 2026-10-15** (owner: "1 and 2 remain on for everyone and can go now").
All were on for everyone. The code no longer reads them and always does what they did when on; the off
paths are deleted. Every check for a native piece stays: over-the-air updates still reach builds 10–12,
which lack the build-11 and build-13 modules, and there each feature still hides or falls back exactly
as before. None of the twenty was written to the App Group for the iPhone side to read (only
`control-post-workout` and `siri-shortcuts` are), so nothing native changed. **Delete each one in PostHog
only after every phone has the update that removes it:** a phone on an older update reads a missing key
as off, which would hide the feature (or, for the four that were default off in code, keep it hidden)
until it loads the update.

- `contacts-finder` — Find friends in your contacts (camera's waiting card, Settings, Your invites);
  shown wherever the build has expo-contacts (build 13+).
- `emoji-keyboard` — the emoji button and panel in a conversation (build 13+, with the native module).
- `message-reactions` — hold a message to react, reaction badges, double tap for a heart.
- `point-fly-in` — a later answer's +1 flies into the points counter, with Apple's rolling digits where
  the build has @expo/ui.
- `feed-develop` — after you post, your mates' locked posts clear one by one.
- `tag-drain-ring` — the last 6 hours: the tagger's face in a draining ring, one tap at the last hour.
- `answered-stamp` — "Answered @sam" on the photo and the pill-to-tick morph.
- `camera-tab-badge` — a number on the Camera tab while a tag waits.
- `miss-roll-down` — after a miss the counter rolls down to 0, and the miss moment waits for it.
- `profile-points-card` — the profile's bar fills, numbers roll, and the last three mates answered.
- `widget-tagger-photo` — the tagger's photo on the widget and Live Activity (still behind
  `live-activity`, which is held back).
- `app-clip` — the app takes the invite the App Clip handed over, at once (it no longer waits for
  PostHog). The clip itself is still turned off in App Store Connect, not in the app.
- `share-to-mahi` — "Post to Mahi" from Photos (1–2 photos) opens the Camera page with them as the shots.
- `shutter-sound` — Apple's shutter sound at the press, in step with the haptic, on iPhones with build 13+;
  older builds and Android keep the camera's own sound.
- `widget-background-refresh` — the widget refresh task is registered at launch on build 13+ (the app no
  longer unregisters it).
- `ios-sf-symbols` — Apple's own icons on iPhones with the symbols module (build 11+); drawings elsewhere.
  Was default off in code.
- `private-accounts` — Privacy controls (Settings → Security and privacy), the public/private choice after
  sign-up, follow requests (in Settings and at the top of Notifications) and Remove a follower. Was default
  off in code; needs migration `20261008170000_private_accounts` (live).
- `share-sheet` — Share and every "Invite a friend" open Mahi's own share sheet, and a post sent in a chat
  shows as a card. The old straight-to-the-phone's-sheet invite is deleted ("Share to…" on Mahi's sheet
  still opens the phone's).
- `profile-bio-and-counts` — follower and following counts and the bio on every profile; "Friends" sits at
  the end of the counts line and "Your invites" beside the invite button. Was default off in code; the bio
  needs migration `20261010110000_profile_bio` (live).
- `account-delete-reasons` — Delete account opens the sheet: why you're leaving (eight quick picks;
  "Something else" takes up to 180 characters), then five lines to tick and the word "delete" to type.
  The one-step pop-up is deleted. If saving the reason fails the account is still deleted, with no
  reason. Was default off in code; reasons need migration `20261013100000_account_deletion_reasons`
  (live). `ui/src/components/DeleteAccountSheet.tsx`, `ui/src/lib/accountDeletion.ts`.

## Creating / managing flags

Flags are managed through the project-scoped **PostHog MCP** (`.mcp.json`, see below). Create a flag at 100% for
everyone: `active: true`, one release condition with `rollout_percentage: 100` and no property filters.

REST equivalent (used to seed the current set), `POST` to
`https://eu.posthog.com/api/projects/130791/feature_flags/` with `Authorization: Bearer <personal-api-key>`:

```json
{ "key": "my-flag", "name": "My flag", "active": true,
  "filters": { "groups": [{ "properties": [], "rollout_percentage": 100 }] } }
```

## MCP scoping & keys (project-specific)

Both backend database and analytics connections are defined **only** in this repo's git-ignored local
settings and enabled only for this project — they do **not** load in any other project, and no
user-wide servers are set for Mahi.

- **Supabase MCP** — pinned to `--project-ref=pzepodsppqtvptzmwxzs` (the Mahi project); it cannot reach any other
  Supabase project.
- **PostHog MCP** — `mcp-remote` to `https://mcp.posthog.com/mcp?project_id=130791`, authenticated with a
  **personal API key (`phx_…`)** passed via the `POSTHOG_AUTH_HEADER` env var. PostHog has a single MCP host
  (`mcp.posthog.com`) that auto-routes to your data region (EU here) from the key — there is **no**
  `eu.mcp.posthog.com` (that hostname has no DNS record). `?project_id=130791` pins the Mahi project.

**Two PostHog keys, two purposes — never mix them:**
- The app SDK uses the **public project key** (`phc_…`) via `EXPO_PUBLIC_POSTHOG_API_KEY` (safe to ship).
- The MCP uses the **personal API key** (`phx_…`), which lives **only** in `.mcp.json`. It must **never** go in
  `EXPO_PUBLIC_*` / `.env` — those are bundled into the shipped app.

**Hard project-lock for PostHog:** a personal API key reaches the whole PostHog org unless restricted. For a true
guarantee that this key only touches project 130791, scope it in PostHog → Settings → Personal API keys to that
project with `feature_flag:read` + `feature_flag:write` scopes only. Rotate the seed key before launch.

**A late post after a missed tag:** `late-posts` (**default off in code; in PostHog at 100% but switched off until the database push**, added 2026-11-11). On: when your tag ran out and you have not posted since, the camera opens for
one late post ("You missed @sam’s tag. You can still post late."), the locked feed says "Post late", and the
miss screen says you can still post late. Off: the camera keeps "Waiting for your next tag". The server allows
the late post either way once migration `20261111100000_late_posts_and_60_hour_tags` is live, and a late post
always shows "Posted 2 days late" to everyone. Switch it on only after that migration is live. A late post earns a
point once `20261111110000_quiet_posts_and_late_points` is live.

**Share your profile:** `profile-links` (**default on in code, on at 100% in PostHog since 2026-12-12**, added 2026-12-12). On: Settings → Friends shows "Share your profile" (the phone's share sheet) and "Copy profile
link", both with `togethermahi.com/u/<username>`. Off: neither row shows. Profile links that arrive still open the
profile either way. Switch it on only after the website with the /u/ page is deployed.

**A quiet post after 3 days with no tag:** `quiet-posts` (**default off in code; in PostHog at 100% but switched off until the database push**, added 2026-11-11). On: when you have posted before, have nothing to answer and your last post was 3 days
ago, the camera opens for one post ("Nobody has tagged you for 3 days. Post one yourself."), and the locked feed says
"Post". It tags 3 and earns a point. Off: the camera keeps "Waiting for your next tag". The server allows the post
either way once migration `20261111110000_quiet_posts_and_late_points` is live. Switch it on only after that.

**Snapchat and Instagram invites:** `social-invites` (**default on in code, on at 100% in PostHog since 2026-12-12**,
added 2026-12-12; needs the 1.0.0 build). On: Invite a friend shows Snapchat and Instagram buttons that open those
apps' own screens (decision #253). Off: no such buttons; both stay reachable through Share to…
`ui/src/lib/socialInvite.ts`, `ui/modules/mahi-social-share`.

**Recent searches:** `recent-searches` (**default on in code, on at 100% in PostHog since 2026-12-12**, added 2026-12-12). On: before you type, search shows the people you opened from search, newest first, with
their current names and photos; tap one to open their profile, the × takes one off, "Clear all" asks first
(the phone's own alert) and empties the list. The list is kept on the server and read fresh each time search
opens (a loading state, then the list); the phone keeps no copy. Anyone blocked either way and banned accounts
are left out; private accounts stay in, as search shows them. Off: the usual "Find friends" line. Needs
migration `20261212100800_recent_searches` live first. `ui/src/components/GlobalSearchOverlay.tsx`,
`ui/src/api/recentSearches.ts`, `ui/src/lib/recentSearches.ts`.

**Buttons under a push:** `push-actions` (**default on in code, on at 100% in PostHog since 2026-12-12**, added 2026-12-12; needs the next native build). On: a tag, its reminders and the feed-lock pushes offer "Open
camera"; a missed tag offers "Post a workout"; a push about a person (follow, request, like, comment, message,
tag answered, invite joined) offers "View profile". Each button only opens Mahi on that screen, like a tap; none
writes anything or asks to type. Off: the phone takes the buttons away and a pushed button goes where a tap goes.
The server names the button set on every push (`supabase/functions/send-push/categories.ts`, harmless where the
phone has no buttons). `ui/src/lib/pushActions.ts`, `ui/src/lib/push.ts`, `ui/src/hooks/usePushRouting.ts`.

**Long press on the app icon:** `quick-actions` (**default on in code, on at 100% in PostHog since 2026-12-12**,
added 2026-12-12; needs the 1.0.0 build). On: Post a workout, Find mates and Messages; each only opens its page.
Off: the icon offers nothing. `ui/src/hooks/useQuickActions.ts`, `ui/src/lib/quickActions.ts` (decision #261).

**The phone's own short sheet:** `native-short-sheets` (**default on in code since 2026-12-12, on in PostHog**, added 2026-10-10; owner, on
Invite a friend: "The sheet have like a weird overlay does it use the native sheet?"). On, on an iPhone build
that has Apple's SwiftUI views (11 and later): Invite a friend opens as Apple's own short sheet, sized to its
content, with its dimming, grab handle and swipe down. Off, build 10 and Android: our own short sheet. Either
way every short sheet (Invite a friend, the invite you accept, Edit caption, the emoji keyboard, the camera's
caption) goes through `ShortSheet`, where the grey fades in on its own and only the card slides up (with Reduce
Motion the card fades too); it used to be one see-through layer that slid up, grey and all. The four with a text
field or a confirm stay our own until each is seen as the native one on a phone with the keyboard up
(`native` on `ShortSheet`). `ui/src/components/ShortSheet.tsx`, `ui/src/lib/shortSheet.ts`.

