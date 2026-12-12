/**
 * OTA counter — how many over-the-air updates since the last native build. Shown on the version
 * line (`v0.1.0 10.09`) as proof on the phone that an update landed.
 *
 * Never edit by hand:
 *   - every OTA update:   node scripts/bump-build.cjs --ota   (then commit, then publish)
 *   - every native build: pnpm release:prepare                (build +1, this back to 0)
 *
 * History (newest first):
 *   build 14 · 01 — a tag gives 60 hours; after a missed tag you can post once, late ("Posted 2
 *     days late"), and after 3 days with no tag you can post once yourself; both earn a point
 *     (both behind switches, off until switched on); on build 13 phones it also brings everything
 *     listed under build 14 · 0 (2026-11-11)
 *   build 14 · 0 — native build 14: Google sign-in built in (switched off), Copy link with
 *     expo-clipboard, the App Clip reads /i/<username>/<code>, contacts and location permission
 *     wording; everything since 13.56: feed rows removed, 20 switches made standard (2026-10-15)
 *   build 13 · 56 — security fixes: comments go through the server (500 characters, no double
 *     posts, limits), reactions arrive with their message, sign-up shows the username rule; one
 *     shared profile picture everywhere; the contacts screen says what is kept when you text an
 *     invite; crash reports leave out typed values (2026-10-15)
 *   build 13 · 55 — invite links show who sent them: togethermahi.com/i/<username>/<code> instead
 *     of a long key; older links still open (2026-10-15)
 *   build 13 · 54 — deleting your account takes two steps: say why you're leaving (or write it,
 *     180 characters), then tick each thing that goes and type delete; the reason is kept with
 *     nothing that says who you were (2026-10-13)
 *   build 13 · 53 — sideways swipes off the camera no longer get dropped; profile grid rows and
 *     the points numbers keep their place; a chat opened from a sheet clears the status bar and
 *     shows the other person's picture; the emailed code's boxes can be tapped again and show a
 *     cursor (2026-10-12)
 *   build 13 · 52 — share buttons for other apps wear their own colours and real logos (WhatsApp
 *     green, Messages green) (2026-10-10)
 *   build 13 · 51 — no Snapchat or Instagram share button until a build can open those apps' own
 *     share screens; both stay reachable through the phone's own sheet (2026-10-10)
 *   build 13 · 50 — page swipes follow real swipes: a short sideways flick now turns the page (from
 *     159 swipes recorded on the camera); a temporary swipe check; the phone's reason is reported
 *     when it won't open WhatsApp or Messages (2026-10-10)
 *   build 13 · 49 — the Invite a friend sheet is one colour to its bottom edge (no see-through
 *     strip under it) (2026-10-10)
 *   build 13 · 48 — under your own grid, your next step and its button (answer a tag, or invite a
 *     friend); tab bar titles keep the phone's own lettering on iPhone, so none sits low (2026-10-10)
 *   build 13 · 47 — a line under a profile's last post says the grid has ended; no points pill on
 *     grid photos; the points card shows an info mark, not an arrow (2026-10-10)
 *   build 13 · 46 — profile grid tiles are a little taller than square (four wide to five tall)
 *     (2026-10-10)
 *   build 13 · 45 — Your invites is clearer: an Invite a friend button, one status line per link
 *     (not joined yet, when it went, how long it works), Send again and Cancel invite (2026-10-10)
 *   build 13 · 44 — short sheets: the grey fades in on its own and only the card slides up;
 *     Invite a friend opens as the phone's own short sheet on builds that have it (2026-10-10)
 *   build 13 · 43 — one new type system across the app (Inter Tight, named text sizes);
 *     share sheet like Instagram's (a grid of friends, Copy link, round buttons; a shared post is a
 *     card in chats); feed: pinch to zoom, the small photo never over the name, nothing white
 *     between posts, the timer out of the header; old posts scroll up and down, sideways exits;
 *     profile: three-across grid, picture on the right, Invite a friend circle; Friends opens as a
 *     sheet; Messages has no back arrow; Camera tab brings the camera back from the feed; easier
 *     sideways swipes; privacy controls move into Security and privacy; follower and following
 *     counts and a bio on profiles (2026-10-10)
 *   build 13 · 42 — temporary swipe check on the camera (no visible change) (2026-10-09)
 *   build 13 · 41 — feed timer: just the ring and the clock, clear on the right (2026-10-09)
 *   build 13 · 40 — one swipe to the feed (no halfway stop); pull down from the first post or tap
 *     Switch to camera to go back; the small photo clears the name row; first photos load sooner
 *     (2026-10-09)
 *   build 13 · 39 — full-screen feed again (one post per screen; rows behind feed-rows, off); the
 *     camera minimises as the feed grows to full screen, following the finger (2026-10-09)
 *   build 13 · 38 — before the feed loads, the swipe up says loading / Try again instead of an
 *     empty grey feed; a dropped feed read retries once (2026-10-09)
 *   build 13 · 37 — the circle beside the bell shows camera / feed / padlock, icons scrolling with
 *     the swipe; a locked feed always says why (never a blank panel) (2026-10-09)
 *   build 13 · 36 — FEED over the shutter with rising arrows (no pill); swiping from the camera
 *     to Messages works again; no dot on empty screens; the caption @ picker says 1 on a first
 *     post; old invite step and link list removed (2026-10-09)
 *   build 13 · 35 — core workflow: the first post tags 1 mate (Hold up, contacts when no
 *     friends, WhatsApp / Messages / Snap / IG); onboarding is cards → private or public →
 *     notifications; Replying to and Invited circles on posts; the selfie matches the preview;
 *     the tag screen's Post is the confirmation (2026-10-09)
 *   build 13 · 34 — the pull down goes all the way in one swipe (its peek looked stuck)
 *     (2026-10-08)
 *   build 13 · 33 — the feed goes all the way up; a divider on every row; the pull down slides to
 *     the peek before shrinking; the arrow is the app's own; a smaller locked lift; tidy-up
 *     (2026-10-08)
 *   build 13 · 32 — locked panel: the reason on top, the padlock and the button side by side;
 *     the pixel athlete is gone (2026-10-08)
 *   build 13 · 31 — the locked feed never asks someone who has posted for a first workout; the
 *     header stays when the camera lifts; the reason shows once (2026-10-08)
 *   build 13 · 30 — the swipe up to the feed uses the camera's own gesture (as reliable as the
 *     pull down) and reacts sooner (2026-10-08)
 *   build 13 · 29 — two-stage camera swipes: the first pull down or swipe up nudges to a peek; a
 *     second swipe or a tap goes the rest (2026-10-08)
 *   build 13 · 28 — a frosted camera says why (padlock, reason, live clock) and keeps a locked
 *     shutter; swipe up slides the camera up to a strip with the feed behind (mirror of the pull
 *     down) and reacts sooner (2026-10-08)
 *   build 13 · 27 — the pill beside the bell morphs: question mark, up-arrow when the camera
 *     nudges down, camera icon while the feed is up (2026-10-08)
 *   build 13 · 26 — roadmap circles do their step; Invite friends under the roadmap; shorter
 *     step words (2026-10-08)
 *   build 13 · 25 — locked feed: swiping up lifts the camera a quarter with the reason and one
 *     button underneath; the pulled-down camera's roadmap starts right under the points pill
 *     (2026-10-08)
 *   build 13 · 24 — on the camera, swiping sideways changes pages again and swiping up opens
 *     the feed (both broken in 13.23) (2026-10-08)
 *   build 13 · 23 — camera and feed on one screen: swipe the camera up into a card and the feed
 *     takes over; Feed and Camera pills; a post opens the feed; no Feed tab (2026-10-08)
 *   build 13 · 22 — the locked feed's pixel athlete cycles through a runner, a weightlifter,
 *     jumping jacks and push-ups (2026-10-08)
 *   build 13 · 21 — fixes the crash on opening Mahi in 13.19 and 13.20 (2026-10-08)
 *   build 13 · 20 — fixes a possible crash in 13.19 when camera permission changes (2026-10-08)
 *   build 13 · 19 — pulled-down camera: the selfie window shrinks with it, the arrow rides down
 *     to the card, and a swipe up anywhere brings the camera back (2026-10-08)
 *   build 13 · 18 — tab bar labels stay in line with the Camera tab selected (both Camera
 *     pictures share one size) (2026-10-08)
 *   build 13 · 17 — tapping a locked row wiggles the padlock line (2026-10-08)
 *   build 13 · 16 — the locked feed's padlock line stays put while the rows scroll (2026-10-08)
 *   build 13 · 15 — the locked feed's padlock, pixel athlete and "Post your first workout" sit
 *     in one black / white line (2026-10-08)
 *   build 13 · 14 — feed rows with hairline dividers (no blue lines); the lock card is black /
 *     white with the app's padlock and a little pixel athlete on its button (2026-10-08)
 *   build 13 · 13 — the locked feed's rows show again (the mid-feed pill had pushed them off
 *     screen since 13.08); the camera's pull arrow is a round pill beside the bell (2026-10-08)
 *   build 13 · 12 — locked feed rows are skeleton rows with mock counts, visibly blurred (not a
 *     flat block) (2026-10-08)
 *   build 13 · 11 — locked feed rows show real blur: the poster's photo, enlarged and blurred,
 *     behind the frost and in both previews; the flat blue tint is gone (2026-10-08)
 *   build 13 · 10 — locked feed rows are the real row under full frost (like the camera's cover);
 *     the camera's selfie-next window shows while waiting too (2026-10-08)
 *   build 13 · 09 — fixes the crash on opening Mahi in 13.08 (the tab-grow motion) (2026-10-08)
 *   build 13 · 08 — tab taps grow the page in (Netflix-style); feed rows at Messages size with two
 *     previews; a locked feed is unreadable frosted rows with one gradient lock pill; no camera
 *     shake on open; roadmap edge to edge with only the buttons under it (2026-10-08)
 *   build 13 · 07 — the feed is rows (tap to open full screen, hold to preview); a locked feed
 *     is frosted rows with one lock pill; the pulled-down camera is a portrait card with the
 *     roadmap above it; black / white cards and buttons, blue arrow (2026-10-08)
 *   build 13 · 06 — Camera tab in Mahi blue, larger when selected; the camera's pull arrow stays
 *     under the header and the card behind scrolls; workout roadmap; conversations open from their
 *     row (2026-10-08)
 *   build 13 · 05 — camera pull: one white arrow and a smaller, plainer card; picking friends is
 *     a grid of faces and names you tap to tick (2026-10-08)
 *   build 13 · 04 — welcome shows the three-step workout loop (show up, get tagged, pass it on);
 *     fitness-first wording on the welcome cards, locked feed and first camera (2026-10-08)
 *   build 13 · 03 — pulling the waiting camera down shrinks it into a small card and shows a
 *     compact accountability card with two actions; camera pills press like glass; Settings cards
 *     stack under their titles; a line sun / moon for light and dark (2026-10-08)
 *   build 13 · 02 — the waiting camera pulls down to open the card behind it (tap the arrow to
 *     close); profile line "Only you are accountable for showing up." (2026-10-08)
 *   build 13 · 01 — post photos download once per phone instead of on every open; profile photos
 *     uploaded at 1080 px (2026-10-08)
 *   build 12 · 38 — "friends" instead of "mates" everywhere; invite buttons say "Hold someone else
 *     accountable"; fixes from the new-user walkthrough (joined invites say you follow each other,
 *     ended links say so, who you just tagged after the +1, plain "and 2 more", VoiceOver and
 *     Reduce Motion fixes) (2026-10-08)
 *   build 12 · 37 — closing the share sheet no longer leaves an unsent invite; buttons say "Invite an
 *     accountability mate"; the camera gives when pulled down; the +1 flies into the counter;
 *     the feed clears post by post; last-6-hours ring; Answered stamp; Camera tab badge; miss
 *     roll-down; profile points card (2026-10-07)
 *   build 12 · 36 — Your invites say who each link went to and how (WhatsApp, Messages, a contact),
 *     what it does and when; Resend goes back to the same place; Waiting, Joined, Older groups;
 *     off switches for the new native features (2026-10-07)
 *   build 12 · 35 — hold a message for Apple's menu with a quick emoji row; reaction badges;
 *     double-tap to heart; the light/dark toggle is felt (2026-10-07)
 *   build 12 · 34 — the camera names the mates on your clock; "@sam is waiting on you"; a miss
 *     moment once per miss; mates wording throughout; invite messages say 48 hours; the website
 *     invite page says who tagged you (2026-10-07)
 *   build 12 · 33 — you can tag back the mate you answer; three mate circles fill as you tag;
 *     posts say "Answered @sam in 2h"; new sign-ups load their profile and claim their invite
 *     reliably (2026-10-07)
 *   build 12 · 32 — tips redone: Apple's own popover on the thing it explains (spotlight on older
 *     builds); a count badge on See your invites and a Your invites row in Settings; the waiting
 *     card says why you post when tagged (2026-10-07)
 *   build 12 · 31 — Your invites: see who you invited and who joined; resend once a day (3 times)
 *     or cancel a link (Profile, and the camera's waiting card) (2026-10-07)
 *   build 12 · 30 — a padlock on the Feed tab while the feed is locked; invite link opens and the
 *     app update are counted in PostHog (2026-10-07)
 *   build 12 · 29 — Invite a mate any time; a first post that answers a mate needs no tags;
 *     one-time tips where people get lost; tag clock turns yellow under 6 hours; a reminder of an
 *     open tag when Mahi opens (2026-10-07)
 *   build 12 · 28 — new people are guided by how they arrived (tagged by a mate, or alone); your
 *     first post earns your first point; every tag countdown ticks; a +1 celebration explains
 *     each point; clearer first-time wording (2026-10-07)
 *   build 12 · 27 — the camera's tag pill no longer covers the points counter; after deleting your
 *     posts the camera no longer offers a free first post (2026-10-07)
 *   build 12 · 26 — profile workout grids have hairline gaps between rows again (2026-10-07)
 *   build 12 · 25 — the camera tells someone posting for the first time whose tag their post
 *     answers (2026-10-07)
 *   build 12 · 24 — live follow/unfollow, likes and comments; blank names no longer crash; twelve
 *     always-on switches made standard; crash reports and founder analytics (Sentry, PostHog);
 *     a failed profile photo save keeps your photo; sign-up checks if a username is free on the
 *     server (2026-10-07)
 *   build 12 · 23 — the feed shows only your latest post among the people you follow, newest
 *     first; older posts stay on your Profile (2026-10-07)
 *   build 12 · 22 — sideways swipes work on Profile again; Messages and Profile swap places
 *     (Messages, Feed, Camera, Profile); the crew strip over the feed is gone (2026-10-07)
 *   build 12 · 21 — tag requests and invite links say before acceptance that both people will
 *     automatically follow each other, then confirm it after acceptance (2026-10-07)
 *   build 12 · 20 — right-swipe dismissal restored on profiles and added to friends lists;
 *     follow/unfollow reconciles from the database and open friend lists update live (2026-10-07)
 *   build 12 · 19 — six-blade launch iris, focus/capture/release haptics, direct app reveal and
 *     Reduce Motion fade (2026-10-07)
 *   build 12 · 16 — Maximus's Q1-Q10 answers, deletable posts with permanent first-post history,
 *     any mix of friends and people not on Mahi in the three tags, stable media caching, and the
 *     Settings security/privacy reorganisation (2026-10-06)
 *   build 12 · 06 — search magnifier on the Profile screen (2026-10-05)
 *   build 12 · 05 — pinch to zoom on post photos, for everyone (2026-10-05)
 *   build 12 · 04 — profile picture as a circle (tap outside to close), smooth swipe off a profile, like/comment higher, live feed countdown, no-tags card, invites carry their code, refused posts keep their photos; pinch to zoom built but off (2026-10-05)
 *   build 12 · 03 — Messages is the last swipe page: Camera ⇄ Feed ⇄ Profile ⇄ Messages (2026-10-05)
 *   build 12 · 02 — swipe pages in one row, Camera ⇄ Feed ⇄ Profile, no up/down swiping; Messages opens from its tab; tab bar order Camera, Feed, Profile, Messages (2026-10-05)
 *   build 12 · 01 — phone's own tab bar on build 12 with the swipe pages kept (tap a tab or swipe); new tag screen and in-app invites built but off (2026-10-05)
 *   build 10 · 27 — the full-screen notifications page and camera reminder line (hidden until push is switched on); message alerts open Messages (2026-10-02)
 *   build 10 · 26 — Mahi points replace the streak wording (Points and Best, N points badges); glass bar on the camera only (2026-10-02)
 *   build 10 · 25 — tap a comment to open the commenter's profile (2026-10-02)
 *   build 10 · 24 — camera flash and selfie screen flash, sharper photos, richer haptics app-wide; build-11 pieces (Apple icons, hold-to-preview, tap to focus, Didit, RevenueCat) present but off (2026-10-02)
 *   build 10 · 23 — one-scroll profiles, post viewer, profile picture zoom, glass bar on the left, hold to view, raised like buttons, comment likes, Settings/empty-feed tidy-up; video code ready but off until build 11 (2026-10-02)
 *   build 10 · 22 — post when tagged, answered-tag counter (shown as Mahi points since 2026-10-02), rest days and calendar gone (2026-10-01)
 *   build 10 · 21 — sideways and up/down swipes share the touch (Camera sideways fix) (2026-10-01)
 *   build 10 · 20 — more swipe diagnostics (2026-10-01)
 *   build 10 · 19 — solid rail pill outline; swipe diagnostics off-screen (2026-10-01)
 *   build 10 · 18 — preview-only swipe diagnostics (2026-10-01)
 *   build 10 · 17 — invite-3-friends step, password reset, delete account, sentence-case labels, no mic prompt (2026-10-01)
 *   build 10 · 16 — Camera sideways swipe fix; welcome cards; locked-feed card + feed timer; nav rail pill + morph selector + hold-drag; camera two-photo guide (2026-10-01)
 *   build 10 · 15 — sideways swipe on Feed works again (2026-10-01)
 *   build 10 · 14 — native sheets, menus and pickers; password + code autofill; gesture-handler swipes; empty feed below header; profile grid shows 9, suggestions fold away (2026-10-01)
 *   build 10 · 13 — glass nav rail, Inter font, everything on design tokens (2026-09-30)
 *   build 10 · 12 — posts ask for all three slots once invite links are on (2026-09-28)
 *   build 10 · 11 — tag picker says "tagged you, can't tag back" (2026-09-28)
 *   build 10 · 09 — carried over from the hand-typed counter in Settings (2026-09-23)
 */
export const OTA_NUMBER = 1;

/**
 * The Expo SDK the newest native build was made with (build 14: SDK 57). Moved only by
 * pnpm release:prepare. release-check refuses an update from code on another SDK: every build of
 * one version shares a runtime, so it would reach phones whose native side doesn't match.
 */
export const NATIVE_SDK = 57;

/**
 * The Expo SDKs this version's native builds were made on ('version:sdk,sdk'), kept by
 * pnpm release:prepare. Every build of one version shares a runtime, so an update reaches all of
 * them: with two or more SDKs listed, release-check refuses every update until the version changes.
 * 0.1.0: build 10 was made on SDK 55, builds 12–14 on SDK 57.
 */
export const RUNTIME_SDKS = '0.1.0:55,57';
