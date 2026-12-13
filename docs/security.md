# Security rules

The one place for how Mahi stays safe. the project rules file and `RULES.md` point here. Read it before any
database, server function, deep link, sign-in or staff portal change. Written after the full
review of 2026-10-08 (log at the bottom).

## How Mahi can be attacked

The app talks to Supabase directly with the public anon key and the person's sign-in token. There
is no backend server in between. So the database rules (row level security, RLS) and the
`security definer` functions are the only gate. Anyone can make an account, so "signed in" never
means "trusted": always ask what a stranger with a fresh account could read or write.

## Database

- **New table:** `enable row level security`, then `revoke all on <table> from anon, authenticated`
  and grant back only what the app needs. Supabase grants everything to `authenticated` by default,
  so a table with no revoke is open to every policy you write.
- **Writes go through server functions.** The app never inserts, updates or deletes rows that carry
  rules (posts, tags, follows, invites, messages, points, reports). A `security definer` function
  checks `auth.uid()` and the rules, then writes. A direct table write is allowed only for an
  owner-only row with no rules, and then with a column grant (`grant insert (col, col) …`), never a
  whole-table grant. The profile insert at sign-up is the model.
- **Private reads apply the visibility rule.** Posts, photos, locations, messages, contact matches
  and tokens are read through server functions, or through a policy that applies the same rule
  (`can_view_post`: the owner's workouts setting — everyone / followers / friends, private counts as
  followers — not blocked, not banned, feed lock). A policy that only checks `hidden_at`, or
  `using (true)`, is never enough for someone's content.
- **Follows, requests and Controls (20261008170000).**
  - Privacy settings (`is_private`, `posts_visibility`, `tag_permission`, `privacy_chosen_at`) have no
    column update grant; they change only through `set_account_controls`, which validates them.
    Workouts start at `followers` for every existing and new profile, so the change opens nobody up;
    only the person choosing `everyone` does.
  - `follow_requests` is read by its two people only and written only by `set_following`,
    `respond_follow_request`, `set_account_controls`, `claim_invite`, blocks and bans. Accepting
    re-checks bans and blocks; answers are idempotent (`delete … returning`); one "wants to follow
    you" per pair a day and 100 new requests a day per person. Its key is a random id, because a
    live (realtime) delete sends the key to every listener and must not name who asked whom; follow
    back goes only with an accepted request; a ban clears the person's requests, notices and unsent pushes.
  - Follower and following lists: a `follows` row shows to someone outside it only when both people's
    lists are open to them (`can_see_follow_lists`: the owner, or someone the owner's workouts setting
    lets in, with no block). The policy calls that definer function and never reads `follows` itself
    (no recursion). `get_follow_data` returns the relationship fields (`is_following`,
    `follows_you`, `requested`) for the caller (`auth.uid()`) only; follower and following counts
    are public to anyone signed in, except across a block (either way), where `get_follow_data`
    returns none (20261010110000). A bio lives in its own closed table (`profile_bios`: no rights for
    the app at all), is written only by `set_bio` (your own, cleaned, 150 at most, refused for a
    banned account) and read only through `get_profile_about`, which gives the same empty answer for
    a block, a banned account or an unknown id.
    Suggestions count mates in common only through follows the caller may see.
  - One exception, per post (`tag_shows_post`): someone tagged on a post (`post_tags`, or a started
    tag on it), and the tagger of a tag the post answers (`tag_challenges.answered_post_id`), see that
    post, its photo, comments and likes (`can_view_post_for`, used by `can_view_post_id`,
    `can_view_post_object` and `posts_select`). Blocks, bans and the feed lock still win; the poster's
    other posts stay closed.
  - Your own notifications: the app may change only `is_read` (column update grant); type, sender
    and flags are written by the server only.
  - The server is the only judge of who may see or tag whom; the app's switch only shows the screens.
- **`security definer` functions:**
  - `set search_path = public`.
  - The caller comes from `auth.uid()`. Never trust a user id passed in.
  - `revoke execute … from public, anon`, then grant to the roles that need it. Internal helpers
    are revoked from `authenticated` too.
- **After an account is deleted (20261013100000).** Everything that says who the person was goes
  with the account (`account_delete_test.sql`). What stays is one row in `account_deletions` with no
  column that could say who: the reason they picked, their own words (only with "Something else",
  180 characters at most), the day (never the time of day, which could be matched to a log), how
  old the account was in four rough steps and whether it had ever posted. Never a username, name, email, phone number, photo or account id, in the database,
  in Slack or in PostHog. The app can read and write neither that table nor the reason waiting
  with an account; a reason is left only through `set_account_deletion_reason` (your own, from
  `auth.uid()`), and the row is written by a trigger as the profile goes. A reason left and not
  acted on is cleared within the hour, and a failure to leave one is reported to Sentry without
  the reason (Sentry knows the account). The Slack message is built from that row alone: `&`, `<`
  and `>` are escaped, a web address is broken up and previews are off, so someone's words can't
  ping a channel or make a link. Before keeping anything new about a deleted person, ask what law
  requires it.
- **Storage:** buckets holding people's content are private (avatars accepted public); the app
  shows files through signed URLs; the read policy applies the same visibility rule as the rows;
  uploads only into `<your user id>/`.
- **Old paths close with the new one.** When a server function replaces a direct table path,
  remove the old policy and grant in the same release, not "later". Before launch there are no
  store users, so there is nothing to wait for.
- **Every migration test proves both sides:** the owner's path works, AND a signed-in stranger is
  refused (error 42501 or zero rows). Red before the migration, green after (`scripts/db.sh local`).

## Server functions (supabase/functions)

- Each function checks its caller itself; never rely on the platform's JWT setting.
  - Functions acting for a person: read them from the Bearer token with `auth.getUser`. Never a
    user id from the request body.
  - Functions called by the database or cron (`send-push`, `moderate-content`): the
    `X-Internal-Secret` header, compared in constant time, refused when the secret is unset.
  - Webhooks (`didit-webhook`): check the signature over the raw body plus a time window; refuse
    when the secret is missing.
- The service role key stays on the server. Never `EXPO_PUBLIC_*` or `NEXT_PUBLIC_*`.
- **No passwords (2026-12-13):** a new account has none; sign-up and log-in are by emailed code only
  (`send-otp` with `purpose`, `complete-signup`, `login-with-code`). Both answer a one-time sign-in
  token (`token_hash`, from the admin magic-link call, never emailed) that the app trades at once with
  `verifyOtp({ token_hash, type: 'email' })`; it only ever comes in a function's answer, so no app link
  carrying a token is accepted (S-043). `login-with-code` gives one answer, "Invalid or expired code",
  for a wrong code, no account and a banned account; `send-otp` for log-in stores a code for every
  valid email and emails it only to an account, so neither tells whether an account exists (S-022). A
  log-in code can never make an account. Old builds' password paths keep working until they are gone.
- **Codes** (sign-up, log-in, reset): store only the hash, expire in 10 minutes, and count tries on EVERY
  endpoint that checks a code (5 tries a code). **Each code belongs to its request**
  (20261213200900_code_requests): `send-otp` answers a random `request_id` for every valid email,
  account or not, stored with the code; `login-with-code` needs it, and `verify-otp` /
  `complete-signup` use it when sent (older builds send none: then only a code asked from the same
  network counts). A stranger never learns the person's request id, so they can't guess at or use up
  the person's code. **No refusal counts other networks**: per network address 5 code requests a
  minute and 30 an hour; per email from one network 1 code a minute and 5 an hour; 10 tries a day per
  email from one network. A new code retires only the open codes asked from the same network. Across
  networks there are only staff alerts (the problem report): 20 codes for one email in an hour, or
  past 500 log-in codes emailed in an hour. **Log-in codes have no overall cap** (M1); sign-up and
  reset codes keep 500 an hour, which bounds the mail a stranger can make us send to any address.
  Email bombing is bounded at 5 an hour per email per network.
  **Guessing arithmetic:** a try meets exactly one code (its request's), so it succeeds 1 time in
  1,000,000. 10 tries a day per email per network is at most 1 in 100,000 a day per network; going
  past 1 in 10,000 a day on one account needs more than 10 networks (IPv4 addresses or IPv6 /64s)
  aimed at that account in one day, and staff are alerted well before (20 codes an hour for one
  email). Every endpoint that sends or checks a code has a per-address limit (`withinIpLimit`). The
  email check refuses `<>,;"()` and anything over 254 characters (an apostrophe is allowed).
- **No endpoint says whether an email has an account.** `check-email` is gone (M3); `complete-signup`
  answers 409 `email_exists` only after the person's code is right, and the app offers to log in.
- **Bans at log-in:** `login-with-code` refuses `profiles.is_banned` (how staff ban and suspend) as
  well as `banned_until`, with the same answer as a wrong code; a ban that can't be read refuses.
- **An account never exists without a profile:** `complete-signup` (no password) takes the profile,
  checks the username (format, kept names, taken) before trying the code, makes the account, writes
  the profile with full rights and deletes the account again if that fails.
- **One password rule** (`isStrongPassword`) on every endpoint that still sets a password (old builds),
  checked before the code is tried.
- **Accounts are created only by `complete-signup`.** It stamps the checked code
  (`otp_codes.signup_claimed_at`) right before creating the account, and the Before User Created
  hook refuses an email sign-up without a stamp from the last 5 minutes, so the public sign-up
  address can't be used to grab an email (20261008130000).
- **A password change signs out every session** (reset-password, and any future change-password).
- **Apple and Google accounts are made by Supabase at their first sign-in** (`signInWithIdToken`);
  the Before User Created hook lets only `apple` and `google` through besides `complete-signup`'s email
  sign-ups. Apple passes a hashed nonce. Google can't with the free library, so its provider runs with
  Skip nonce check: the token's signature, expiry and Mahi's client IDs are still checked
  (`docs/integrations.md`, Google sign-in).

## The app

- **Links and hand-offs are untrusted:** universal links, `mahi://` links, the App Clip handover,
  the share extension, push payloads, Spotlight, Siri and Control Centre. They may open a screen or
  fill something in. Anything that writes (claim an invite, follow, post, delete, accept) needs an
  on-screen confirm that says what will happen (for invites: "you'll automatically follow each
  other"). Not now = nothing written.
- **No personal data to PostHog or Sentry:** the account id only. No email, phone number, contacts,
  tokens, codes, search text or messages. PostHog may record a rough city from the phone's network
  address on some events (owner, 2026-10-15: keep it); never a postcode or exact place. A deleted
  account is counted (`account_deleted`: the reason, never their words) only after PostHog has
  forgotten the account (`trackAccountDeleted`).
- **Unreleased features start off:** their switch is in `DEFAULT_OFF_FLAGS` and off in PostHog, and
  the iPhone side reads a missing switch as off.
- **The sign-in session lives in the keychain** (`ui/src/lib/sessionStorage.ts`, build 13+); never put
  tokens in AsyncStorage or any other plain storage.
- **A half-finished sign-up lives in the keychain too** (`ui/src/lib/signUpResume.ts`, 2026-12-13, so it
  reopens at its screen; S-126): readable only while unlocked, this device only, no plain-storage
  fallback (builds without the keychain module keep nothing). Deleted when the account is made, when
  sign-up is closed, as soon as the account is made, when anyone signs in, after a day (on the next read),
  and unread on a fresh install (the keychain outlives a deleted app). An Apple or Google one reopens only for its account.
  No password is kept: since 2026-12-13 accounts have none. Only the answers typed so far, and the
  checked code while complete-signup still accepts it (30 minutes); after that a new code comes first.
- Show only what the server returned. Never build a photo address from a stored path yourself;
  ask the server for a signed URL.

## Staff portal (staff/)

- Every page and every server action calls `requireStaff()` itself. A layout check doesn't protect
  actions.
- Return paths after sign-in go through `safeNext` only.
- Anon key only; staff rights come from the staff functions in the database.

## Secrets

- Nothing secret in tracked files. Public by design: the Supabase anon key, PostHog `phc_` keys,
  Sentry DSNs. `.env` files are git-ignored; only `.env.example` is tracked.
- Production secrets are set by the owner (`supabase secrets set`, EAS environments).

## Reviews

- Run a full review (`/security-review`, whole repo: server functions, database, staff portal,
  app, website, secrets) before each native build and before launch.
- Each finding is checked by a second reviewer before it counts. Fixes follow the TDD and migration
  rules, and get a line in the log below.

## Owner settings checklist (outside the code; from the 2026-10-08 checks)

Each is a setting only the owner can change. Tick it here when done.
- [ ] GitHub: make the repo private (Settings → General → Danger Zone). Pushing as a collaborator still
  works; deploy the website by editing `web/DEPLOY.md` as togethermahidev-dev.
- [ ] DNS: `_dmarc.mahitechnology.com` TXT `v=DMARC1; p=none; rua=mailto:<inbox>` (later `quarantine`, then
  `reject`); togethermahi.com TXT `v=spf1 -all` and `_dmarc` TXT `v=DMARC1; p=reject;`.
- [ ] Sentry: Settings → Security & Privacy → "Prevent Storing of IP Addresses".
- [ ] PostHog: delete the `email` and `username` properties from existing persons (the app sends neither now).
- [ ] Supabase Auth → Hooks: "Before User Created" = `hook_require_verified_signup`, on.
- [ ] Auth settings: "Secure password change" on (review 2026-12-13, M2: a stolen session must not
  be able to set a password through the sign-in service's own endpoint).
- [ ] Delete the live `check-email` function (review 2026-12-13, M3).
- [ ] Supabase Auth → Email: minimum password 8 with letters and digits; email code expiry 900 s;
  "Confirm email" on.
- [ ] Supabase Auth → Settings: "Secure email change" and "Require reauthentication to change password" on;
  JWT expiry ≤ 3600 s, refresh token rotation on.
- [ ] Supabase Auth → URL Configuration: Site URL `https://togethermahi.com`; redirect list only `mahi://…`
  and the real domains.
- [ ] Supabase Auth → MFA (TOTP) on before the staff portal is hosted; anonymous sign-ins and manual
  linking off; keep "Allow new users to sign up" on (Sign in with Apple needs it).
- [ ] Supabase Database: SSL enforced; strong password for `posthog_reader`; no Storage S3 access keys.
- [ ] Push go-live: set `EXPO_ACCESS_TOKEN` (`supabase secrets set`), redeploy `send-push`, then turn on
  Expo "Enhanced push security" — in that order.
- [ ] Slack: the address for #account-deletions goes into the database's secret store
  (`account_deletions_slack_url`, an incoming webhook for that one channel); never a bot token.
- [ ] Privacy policy: a draft exists locally (`docs/privacy-policy-draft.md`, git-ignored, written
  2026-10-13 from how the app works). Fill in the points at its top, have a lawyer check it, then
  publish it before launch.
- [ ] PostHog: a deleted person's past activity stays there under their old account id. Decide
  whether it should be removed when an account is deleted (it needs a PostHog key on the server).
- [ ] Later (owner decisions): code-signed OTA updates; raise the update gate to build 13 once it's out
  (older builds keep the session in plain storage); a minimum age.

## Known and accepted

- `match_contacts` tells a signed-in person which of their contacts' hashed numbers and emails have
  accounts. Find friends needs it; accepted (review 2026-12-13).
- Contacts are matched with unsalted SHA-256 hashes. The server doesn't keep them, and only the
  matched accounts come back.
- Texting a contact an invite keeps that contact's name and number with the invite
  (`invites.sent_to_name`, `sent_to_phone`, 20261007290000), so Your invites can say who it went to.
  Only the sender can read them (`get_my_invites`). The app says so on the contacts screen and in the
  phone's contacts permission text (owner, 2026-10-15: declare it); the privacy policy must say it too.
- Invite codes are 6 characters. The database refuses code lookups (`get_invite_preview`,
  `claim_invite`) after 20 unknown codes an hour per caller: the account when signed in, else the
  address (Cloudflare's, else the last `x-forwarded-for` entry), counted in `auth_rate_limits`
  (20261008180000). With no usable address, signed-out callers share one key capped at 1000 an
  hour, so one guesser can't lock everyone out. Full link tokens are not limited.
- Someone can make an account, write up to 180 characters as their reason and delete it, which puts
  those words in #account-deletions. Each message costs a full sign-up (emailed code, rate limits),
  and the words can't ping or link. Delete any message that names someone.
- The `avatars` bucket is public: a profile photo opens by its address without signing in. Only the
  owner can list or change their folder, and `avatar_url` must point into it (20261008150000).

## Review log

### 2026-12-13: sign-in by emailed code, second review

| Finding | How bad | Fix | State |
|---|---|---|---|
| H1: a stranger with no account could lock anyone out of logging in daily: ~100 wrong tries from 7 addresses filled the per-email ceiling across networks, or 5 log-in codes in 5 minutes from one address blocked every network for the hour; a new code also retired the person's open code | High | Random `request_id` per code from `send-otp`, needed to check it; tries per request (5) and per email per network (10 a day); every refusal counts only the caller's network; new codes retire only the same network's; cross-network ceilings are staff alerts (`code_requests_test.sql`, `signIn_test.ts`, `otp_test.ts`, app `otp.test.ts`, `auth.test.ts`) | Committed; owner pushes 20261213200900 and deploys the code functions |
| M1: 500 log-in codes an hour overall let ~100 real emails from 17 addresses block every log-in | Medium | No overall refusal for log-in codes; an alert past 500 an hour (`code_requests_test.sql`, `log_in_codes_test.sql`) | Committed |
| M3: `check-email` answered `{exists}` to anyone | Medium | Function deleted; `complete-signup` answers 409 `email_exists` after the code is right (`signIn_test.ts`) | Committed; owner deletes the live function; the sign-up screen's call goes with its rework |
| L1: the log-in ban check read `banned_until`, which nothing sets | Low | `login-with-code` also refuses `profiles.is_banned`, same generic answer; unreadable refuses (`signIn_test.ts`) | Committed |
| An account could exist with no profile (made, then the app failed to write the profile) | Low | `complete-signup` takes the profile, checks the username first, inserts the row and deletes the account if that fails (`signIn_test.ts`) | Committed |
| M2: a stolen session could set a password through the sign-in service's own endpoint and pass delete-account's recent sign-in check | Medium | Not done this round (owner setting added to the checklist) | Open |
| L2: rate-limit keys use the full IPv6 address | Low | Not done this round | Open |
| L3: the sign-in service's own email code and magic-link sends are a second way in | Low | Not done this round (a Send Email hook that sends nothing) | Open |

### 2026-12-13: full review before the iPhone preview build (build 1, whole repo at b764f658)

Two independent read-only reviews: the server side (every server function, every migration since 2026-10-15 line by line, a static pass over all 131, staff portal, website, scripts) and the phone side (app, App Clip, native modules, widgets; 16 security test suites re-run). Every lesson S-001–S-126 was walked. Result: 0 high, 6 medium, 14 low, plus owner settings. One more finding was caught while combining the fixes (the evidence row below). Lessons applied: S-001–S-126; extended S-016 (a clean-up job must keep what a report holds as evidence), S-075 (a crash reporter records tapped text by default), S-026, S-042, S-085, S-126 and eight more Seen lines.

| Finding | How bad | Fix | State |
|---|---|---|---|
| Code emails could be beaten by a parallel burst: the limits counted, then recorded, let a failed record through and read a count error as 0 (S-025, S-026) | Medium | One atomic database step reserves the slot before sending (per email, per network address, 500 an hour in all) and refuses on any error; tries counted in the same step (ebfbfbe0; `code_send_limits_test.sql`, `tests/parallel/code_limits.sh`: 30 parallel requests send 1 code) | Committed; owner pushes the migration and deploys the code functions |
| A stranger could lock someone out of codes for a day from two network addresses (S-024) | Low | Wrong tries count per email and network, with a 100-a-day ceiling per email (ebfbfbe0) | Committed |
| The identity check checked its daily cap before paying, so parallel calls could open several paid sessions (S-026) | Low | The slot is taken atomically before the paid call (ebfbfbe0; not deployed, switch off) | Committed |
| Apple and Google sign-ins could make an account without the 13+ age and terms check, guarded only by a dashboard switch (S-042, S-122) | Medium | The sign-up hook refuses new Apple/Google accounts; existing ones still sign in; refusals no longer log the email (883e02e9; `third_party_sign_up_refused_test.sql`) | Committed |
| No per-account upload cap or clean-up of unused post files; each upload triggers a 50 MB location-cleaning download (S-035) | Medium | 30 post files an hour and 100 a day per account; a nightly clean-up removes post files over a day old that no post uses (0bbe21cf; `posts_upload_caps_test.sql`) | Committed; owner deploys strip-media-location |
| The nightly clean-up above would also have removed a reported post's files once the post was deleted, losing the evidence staff review (found while combining; S-016) | Medium | Files a report still holds are kept (d6274f38, migration 20261213200700; test 18 in `posts_upload_caps_test.sql`, red before) | Committed |
| `media_clean_failures` kept `<account id>/<file>` forever, even after the account was deleted | Low | Deleted after 30 days and with the account (7337bc36; `media_failures_cleared_test.sql`) | Committed |
| New functions started callable by signed-out callers; nothing kept the whole schema in check (S-002, S-008, S-100) | Low | New functions start closed; two phone-number helpers and five id counters closed to signed-out callers; one standing test fails on any table without row rules, any signed-out right, any definer function without search_path, or any signed-out function off the allow-list (5d10f3e5; `standing_rights_test.sql`) | Committed |
| People search put raw text into the database filter, no escaping, no length cap (S-013) | Low | A server function matches plain text, at most 50 characters and 50 people, never banned or blocked either way (7ba61a67; `people_search_test.sql`, `searchProfiles.test.ts`) | Committed; the app update must ship after the database push |
| The site upload check knew only two key shapes (S-125) | Low | It also refuses old server keys, signed tokens other than the public key, chat hooks and bot tokens, email-service keys and hosting tokens (65a2f2be; script tests 93) | Committed |
| The website sent no HSTS and its content policy covered framing only (S-053) | Low | HSTS and a full content policy (f3885a04; web tests 45; not checked in a browser) | Committed; goes live with the website upload |
| Crash reports carried on-screen text: tap trails used labels and the text inside what was tapped (names, @usernames, contacts' names, messages); the phone's own request trail could hold a typed search (S-075) | Medium | Taps recorded without their text, labels stripped from tap and rage-tap trails, the native request trail off, every report cleaned again before sending (e220c267; `errorReport.test.ts`, `sentryPrivacy.test.ts`) | Committed, ships in build 1 |
| A reopened sign-up refilled the typed password for 24 hours and Show password revealed it (S-126) | Medium | The password is kept only while a code still counts and never before a code is sent; past that it is deleted and the field reopens empty (1e3dc545; `signUpResume.test.ts`). Passwords leave the app entirely with the emailed-code sign-in being built | Committed |
| The iPhone privacy list didn't match the app: post places kept to 3 decimals (Apple counts that as precise), phone number, other user content and search history missing, App Group reason missing (S-085, S-086) | Medium | Places kept to 2 decimals (about 1 km) in the app and the database for new and saved posts; the list names phone number, other user content, search history and reason 1C8F.1 (a5af1747, 1f2595ab; `storeConfig.test.ts`, `location.test.ts`, `post_location_rounded_test.sql`) | Committed; owner updates the App Store and Play privacy answers |
| Android asked for precise location though only an approximate place is kept | Low | Precise and background location blocked; an approximate fix of a few km is accepted (ca2f1817) | Committed, next native build |
| The resend timer kept the sign-up email in plain phone storage, in backups | Low | Only a one-way fingerprint and the time; deleted when the code runs out; old records deleted unread (a2ebd48c; `otp.test.ts`) | Committed |
| A tapped notification's ids weren't checked (S-062) | Low | Only the fixed route list and real ids are used (4b34f22d; `pushRoute.test.ts`, `pushOpened.test.ts`) | Committed |
| No standing secret scan of the app's files (S-072) | Low | A test allows only listed public settings and scans tracked app files for key-shaped text, naming only file and line; proven red with a planted key (32c3bdac, 4b74b166; `secretsInApp.test.ts`) | Committed |
| Copy link on an invite put the person's invite link on the clipboard with no options, so it synced to their other devices and stayed until something else was copied (found while building the Mahi card; new shared lesson S-127) | Low | The Mahi card and Invite a mate both copy the link to this phone only, and it leaves the clipboard after a day (iPhone); post and profile links are public and copy plainly. The card's link is read fresh from the server on each open, never kept on the phone (97e21298 with `copyLink.test.ts`, not yet on sdk-58) | Fixed in the card change; lands with it |
| With passwords gone, the overall hourly cap on code emails also counted log-in codes stored for emails with no account (never sent) and sign-up codes, so a stranger with about 17 network addresses could stop everyone logging in for an hour (found reviewing the sign-in-by-code server change; S-024 extended) | Medium | Log-in codes have their own 500 an hour, counting only codes emailed to an account; sign-up and reset keep their shared 500 (20261213200800 with `log_in_codes_test.sql`, red before, green after; not live) | Fixed on sdk-58; owner pushes it with the sign-in batch |

Checks on the combined branch (sdk-58 at d6274f38): app type check 0, app tests 2308/2308, script tests 93/93, local database replay 2090 ok with the parallel limits test passing; one known failure, `staff_admins_test`, needs the three production staff accounts and fails on every local copy.

Owner settings still open: Sentry "Prevent storing IP addresses"; Expo enhanced push security (S-061); signed over-the-air updates; sign-in rate limits and captcha; "Secure email change"; Realtime public access off; App Store and Play privacy answers (phone number, other user content, search history, approximate location).


### 2026-12-13: first hosting upload of the staff portal (S-125)

| Finding | How bad | Fix | State |
|---|---|---|---|
| The host's build step copies every settings file in a site's folder (`.env.local` and the rest) into each server function it builds, with no setting to stop it. The first staff portal upload, built on the Mac, would have carried the portal's local settings file, including a short-lived hosting token. It stopped before sending anything, because the build referred to packages from the top of the project; neither project has any upload | Medium (caught before anything was sent) | One deploy command, `node scripts/deploy-site.cjs <web\|staff> [--upload]`: committed code only; settings files set aside for the build and always put back; the finished upload refused if it holds any settings file (only `.env.example`), key file, git data, key-shaped text, or a referenced file not committed to git; builds and uploads from the top of the project. Also Next.js's own copy left out (`outputFileTracingExcludes`). Tests: `scripts/deploy-site.test.cjs` (11), `staff/lib/hosting.test.ts` | Committed (ae859a1e, f51f3a7c); the owner sets Root Directory = web / staff in both hosting projects, then deploys with the command |

### 2026-12-12: check against every shared lesson (S-001 to S-117), branch sdk-58

All 117 shared lessons compared with this log and the code: 55 already covered, 21 not applicable
(no payments, payouts, rewards, imports, web views, CSV exports or bookings), 40 never checked. Each
unchecked one was checked in the code; fixes below are on branch sdk-58 with tests, not live.

| Finding | How bad | Fix | State |
|---|---|---|---|
| Deleting an account deleted the reports by and about the person; a banned person could delete to escape the ban (S-016) | High | Reports stay with the person unlinked and the username kept; a banned or suspended profile can't be deleted (trigger); delete-account asks `can_delete_account` first and answers 403 | Built (20261212100000 + delete-account), not live |
| Password reset signed sessions out but kept push tokens (S-044); a failed sign-out still answered success (S-027) | Medium | Reset removes the push tokens; signs out before and after the change and never answers ok if either fails | Built (20261212100100 + reset-password), not live |
| Deleting an account needed no recent sign-in: a stolen token or an unlocked phone could delete it for good (S-044) | Medium | delete-account refuses (403 `reauth_required`) unless the token and its sign-in (`amr`, kept across refreshes) are under 5 minutes old; the app's last step asks for the password (Apple or Google again for an account without one) and signs in again right before deleting; a wrong password deletes nothing | Built; function not deployed (deploy only together with the app update, or older apps can't delete) |
| A refused keychain write put the session in AsyncStorage (S-067) | Low | Never written to plain storage: kept in memory for the run and saved to the keychain on the next try; an old AsyncStorage copy is deleted on first read either way | Committed, needs an update |
| The invite card on the clipboard could sync to the person's other devices | Low | Clipboard item marked this-device-only next to its expiry | Committed, needs a build |
| Staff idle sign-out often left the server session alive: logout was sent with an expired token, and a visit without the last-seen cookie never counted as idle | Low | Sign-out swaps the refresh token for a fresh pair when the access token has run out (or logout answers 401/403), then logs out that session; a missing last-seen cookie counts as idle (staff/lib/revoke.ts, idle.ts, tests) (S-120) | Committed, needs the staff deploy |
| Staff sign-in limit keyed on the first x-forwarded-for entry, which the caller can make up (S-024) | Low | The address comes from the host's own client-address header, else the last x-forwarded-for entry, never the first (staff/lib/loginLimit.ts, tests) | Committed, needs the staff deploy |
| A photo or video whose location cleaning could not be queued (missing secrets, queue error) passed silently (S-019) | Low | Every miss writes a row to media_clean_failures (staff read only); the upload still never fails (migration 20261212101500, pgTAP) | Committed, needs the database push |
| One fresh account could fill the moderation channel's hourly alert limit with 30 reports and push real reports and automatic takedowns into one summary line | Low | Only a reporter's first 3 reports in 24 hours send an alert (every report still reaches the portal); takedowns have their own hourly limit (migration 20261212101500, pgTAP) (S-121) | Committed, needs the database push |
| Sign-up had no minimum age and no terms agreement; the contact number was required (store review 2026-12-12) (S-122) | Medium | 13+ checked on the phone and in complete-signup (`under_13`, `invalid_date_of_birth`; a missing date is refused too, `date_of_birth_required`, so a direct call can't skip the check), terms agreement shown at sign-up and stamped (`terms_accepted_at`), number optional; third-party sign-in stays off until its sign-up path checks age too | Committed, needs the complete-signup deploy |
| A message could not be reported from the chat, only blocked (S-123) | Low | Hold a message, then Report and a reason, through the existing `report_message` | Committed, needs a build |
| Emailed codes (with the email address in plain text) and network-address send-limit records were never deleted (S-124) | Low | Daily job `clear-old-personal-data` deletes both after 2 days, never an unexpired code; the privacy policy states it (migration 20261212101600, pgTAP 12 checks) | Committed, needs the database push |
| Review of the saved half-finished sign-up (2026-12-13, before any build): an expired one was skipped but not deleted, so a typed password could stay in the keychain after the day if the person signed in another way; if the profile save failed after the account was made, it was never cleared; an Apple or Google sign-up wasn't tied to its account, so another account on the same phone could get the first one's answers (S-126) | Low | Deleted on the first read past its day; deleted the moment complete-signup makes the account; deleted when anyone signs in (an Apple or Google one kept only for its own account until its profile exists); reopens only for the same account (`src/lib/signUpResume.ts`, 15 tests) | Committed, ships in build 1 |
| Post locations rounded only on the phone (S-012) | Medium | Server rounds to 3 decimals for every writer, old rows included | Built (20261212100200), not live |
| Old profile columns for phone and birth date still writable (S-011) | Medium | Values moved to the private table and the columns kept empty by a rule (old builds still send them) | Built (20261212100300), not live |
| A failed content-check queue was swallowed (S-019) | Medium | Failure saved for staff; if even that fails the post is refused | Built (20261212100400), not live |
| No request body cap in server functions (S-028) | Medium | One shared reader, 16 KB (512 KB raw for the identity webhook), 413 before parsing | Built, not deployed |
| Functions used only the old service key (S-071) | Low | Prefer the new secret key, fall back to the old | Built, not deployed |
| Staff sign-out refused its own form; no HSTS (S-053) | Medium | Same-origin referrer, same-site check by Sec-Fetch-Site or Origin host, HSTS, tighter content policy | Built, staff site not hosted |
| Staff undo actions ran from any state (S-111) | Medium | Refuse unless hidden/removed/banned; automatic-check takedowns admin-only, marked explicitly (6fc0f3b, 1bd0543) | Built, not live |
| Database password on the push command line (S-074) | Medium | Read from the private password file; push also refuses without a backup under an hour old | Built (`scripts/db.sh`) |
| Builds uploaded untracked local files (S-105); ignore list missed env, key and package files (S-091) | Medium | Builds only from commits; ignore list widened | Built (6bdc8da) |
| CI actions pinned by tag (S-076) | Low | Pinned to commit hashes; a step refuses unpinned ones | Built |
| One version's builds on SDK 55 and 57, so updates crossed native SDKs (new lesson S-117) | High | Release check refuses updates while a version spans SDKs; version 1.0.0 for the next build (owner) | Built (89aac4b, 3923433) |
| Uploaded photos and videos could carry where they were taken: the profile photo kept it when already small, and nothing on the server strips it (S-040) | Medium | Profile photo always saved again (9ed3ffb); server cleans every upload to posts and avatars and removes files it can't clean (ed0207a, decision #248) | Built; function + migration not live |
| The delete screen promised "we keep only your reason" while analytics kept past activity (S-034) | Medium | Analytics person and past events erased with the account; account deleted before any file; wording made exactly true (acad83a, decision #250) | Built; needs the analytics personal key on the server |
| The guard didn't stop printing key files, `git show` of key files, or folder-wide searches reaching .env files (S-073) | Medium | Three rules added to the standard guard kit, with examples; copied here | Fixed 2026-12-12 (local guard) |
| Every session sent performance data to crash reporting, so the monthly quota could run out (S-079) | Low | A tenth of sessions in the store app, all on test lanes (7d02b07); spike protection and a key rate limit are console settings | App fixed; console settings are the owner's |
| Live updates' public access setting and the crash key's rate limit live in consoles, not code (S-083, S-084) | Low | Owner checks: database Realtime settings keep public access off; crash reporting key gets a rate limit | Owner to check |
| Push script accepted any recent file as a backup, so a schema-only dump let a push through (review) | Medium | Needs a schema and data dump pair from one run, both non-empty, under an hour old (81e355d) | Fixed |
| The pinned-actions check refused local actions and quoted names (review) | Low | Accepts local, quoted and digest-pinned images; hashes checked against the releases (e651fe4) | Fixed |
| Staff could keep rights for up to an hour with a second authenticator added outside the portal and then deleted (staff portal review) | Medium | Set-up code for every new authenticator (20261212101000); the staff check requires that this sign-in used the approved authenticator, still present and verified (20261212101200, 19 checks; lesson S-118) | Fixed 2026-12-12 (not live) |
| Staff portal had no sign-in limit, told a non-staff account apart from a wrong password, never locked when idle, and allowed scripts and requests from anywhere (staff portal review, S-053 kept) | Medium | Limits per email and address, one message, 30-minute idle sign-out on server and page, full content policy; tests in `staff/lib/*.test.ts` | Fixed 2026-12-12 (not deployed) |
| Server function errors and staff portal errors were seen by nobody (staff portal review) | Low | Function errors posted to #maintenance, cleaned and limited (`_shared/problems.ts`); portal server errors to error reporting, cleaned, server side only | Fixed 2026-12-12 (needs `PROBLEMS_SLACK_URL`, `SENTRY_DSN`) |
| Alerts to Slack could carry what a reporter wrote, or flood a channel (staff alerts) | Low | Reporter text never posted; typed text made safe; 30 an hour per channel with one summary line; failures never block the action (20261212101100, 29 checks) | Fixed 2026-12-12 (not live) |
| A package release less than a day old was let in by skipping the install waiting period (staff error reporting) | Low | Reverted; pinned to a release past the wait, no exclusions in the workspace file (lesson S-119) | Fixed 2026-12-12 (010f93d) |
| Lessons S-033, S-046, S-112, S-114 | — | Checked: fine (one person per notice; own-account deletion after a typed confirm; backfills use non-null data; push reads the live migration list) | Checked |

### 2026-12-12: Expo SDK 58 and package updates (branch sdk-58, not built)

Every app, website, staff and server package was updated; new releases younger than a day were
refused by the install's age rule and the older release used instead (no exceptions added). The
camera patch was redone for camera 58 and read line by line. The database command-line tool went
from 2 to 3 on the owner's Mac.

| Finding | How bad | Fix | State |
|---|---|---|---|
| The database tool's version 3 names the real database with `--remote`; the guard refused a reset only with `--linked` or `--db-url`, so a reset with `--remote` would have passed (lesson S-116) | Medium | Guard refuses `--remote` too, with tests; the database script's push uses `--remote=` | Fixed 2026-12-12 (guard is local; script in 84a818a) |

### 2026-10-15: full review (database, server functions, app, website, staff portal, secrets)

Read from the code and migration files; the live database tools were not connected, so nothing
was checked against prod. Local database tests: 1530 pass, the same 2 as before fail
(`messages_test` set-up, `staff_admins_test`). No secrets in tracked files or git history; no
website XSS or open redirect; no High finding.

| Finding | How bad | Fix | State |
|---|---|---|---|
| Comments are written straight into the table: no length cap, client-set `created_at`, and a push for every comment | Medium | `add_comment` only (500 characters, 10 a minute, 200 a day, client id makes retries safe); one comment notice per person per post every 10 minutes | Live 2026-10-15 (20261015100000 + OTA 13.56) |
| Message requests: no daily cap on new requests or shared posts; a declined sender can unsend and send again to push again | Medium | 20 new requests a day; a request waits for an answer even unsent or declined (still quiet) | Live 2026-10-15 (20261015100000) |
| Sign-in codes: 5 tries a code and 5 codes an hour per email, but no daily cap, so slow guessing across many accounts adds up | Medium | 15 wrong tries a day per email; address limits on verify, reset, complete-signup and check-email; one password rule; tighter email check | Built; deploy refused 2026-10-15 (the Supabase CLI's account lacks rights): owner to deploy |
| Staff powers need only a password: `require_staff` doesn't ask for a second step (`aal2`) | Medium | `require_staff` and `is_staff` need `aal2`; the portal asks for an authenticator code; sign-out only by the button | Database live 2026-10-15 (20261015110000); staff portal not hosted yet |
| Contacts texted an invite: name and number kept while the app said nothing is saved | Medium | Declared on the contacts screen and in the permission text (owner chose to keep and declare) | Fixed in the app 2026-10-15; permission text needs build 14 |
| PostHog can geolocate some events (no `disableGeoip`), against the rule above | Medium | Owner chose to keep it: the rule and the privacy draft now say so | Accepted 2026-10-15 |
| Usernames and names have no server-side format check (lookalikes, "Mahi Team" as a name in pushes) | Medium–low | Username format, kept names, case-blind uniqueness; names cleaned and capped; no "Mahi" display name (decisions #225, #226) | Live 2026-10-15 (20261015130000) |
| Write rights nobody used (the app's settings, changing likes and blocks, deleting profiles), already refused by the rules | Low (defence in depth) | Rights closed | Live 2026-10-15 (20261015120000) |
| Smaller: a private account's next post showed to a stranger who tagged it; reaction removals and "declined" visible through live updates; suggestions with no page cap; no caption cap on new posts; database error values to Sentry; `db.sh try` and backups; Slack text with bare domains | Low | Private + Everyone reads as Approve (#227); reactions travel on their message; `declined_at` closed to both people; 50 a page; 200 characters; values stripped before Sentry; `try` refuses a file that would end its transaction, backups private; domains and emails broken up | Live 2026-10-15 (20261015130000 + OTA 13.56) |
| Blocking ends tags both ways, so a tag can be escaped by blocking | Low (game rule) | Kept on purpose: safety over the game rule (#228) | Accepted 2026-10-15 |

### 2026-10-08: full review (server functions, database, staff portal, app, website, secrets)

| Finding | How bad | Fix | State |
|---|---|---|---|
| Any signed-in person could read every post row (caption, photo path, location) and every file; the feed lock and follows were checked only inside the feed functions | High | Posts policy applies `can_view_post`; posts bucket private with the same rule on files; `get_feed_posts` closed | Live 2026-10-08 (20261008100000) |
| Anyone could tag any non-friend on their post by writing to `post_tags`, and push-notify them | Medium | Direct writes to `post_tags` closed; tag notification skips blocked pairs and banned people | Live 2026-10-08 |
| Someone polling the public sign-up address could take an email while its owner was part-way through sign-up; a password reset didn't sign them out | Medium | Sign-up hook requires `complete-signup`'s stamp on the checked code; `complete-signup` counts code tries; `reset-password` signs out every session | Live 2026-10-08 (database + functions) |
| An invite link made a signed-in new account Friends with the sender with no confirm | Low–medium | Confirm sheet (Accept / Not now) before claiming; unread badge ignores blocked people | Next OTA |
| Direct writes to `posts` skipped `create_post` (bans, reactive posting, 3 tags, own media) | Low (game rules) | Direct post inserts closed | Live 2026-10-08 |
| A new account could set its own points and account age at sign-up | Low (game rules) | Profile insert limited to the sign-up columns | Live 2026-10-08 |
| `message_reactions_json` callable signed out; `get_suggested_follows` trusted a passed-in id; `check-email` read only the first 50 accounts | Low | Revoked; uses `auth.uid()`; looks the email up directly | Live 2026-10-08 |
| The sign-in session sat in plain app storage (AsyncStorage) | Low | Kept in the keychain (expo-secure-store, readable after first unlock, this device only); an old session moves over on first read | Committed; needs build 13 (builds 10–12 keep AsyncStorage) |
| Staff sign-in return path accepted a tab or newline (browsers drop them, turning it into another site's address) | Low | `safeNext` refuses control characters | Committed; live when the staff portal is hosted |
| Second review: reporting a post or comment you can't see showed you its copy; comment-like lists ignored the post's rule; comments and likes were readable on any post | Medium | Report copies staff-only; `get_comment_likes` / `get_comment_likers` and the comment and like read rules follow the post | Live 2026-10-08 (20261008120000, 20261008130000) |
| Live Supabase check 2026-10-08: the app could still write `follows` directly (follow across a block, follow-spam pushes); `avatar_url` could point anywhere (tracking image, someone else's photo); anyone could list every avatar file; signed-out callers could call the message reaction functions; anon kept table rights in `public` and authenticated kept truncate/references/trigger; the old direct report insert rule was still there; `answered_by_post` / `post_invites` (invite links) were callable by anyone | Medium | Follows only through `set_following` and no follow notice across a block or from a banned person; `avatar_url` must be this project's avatars address in your own folder; avatar files listable only by their owner (bucket stays public for image links); reaction functions signed-in only; anon has no table rights, authenticated no truncate/references/trigger (also for new tables); reports only through `report_*`; the two helpers internal; the unused direct follow and report calls removed from the app | Live 2026-10-08 (20261008150000). Phones older than OTA 12.20 lost Follow (none before launch) |
| Public and private accounts (owner feature, 2026-10-08): every follow list was readable by anyone signed in, and `get_follow_data` trusted the id it was given | Medium | Follow lists follow the owner's workouts setting (a row shows only when both people's lists are open to you); `get_follow_data` answers only for the caller and is not callable signed out; requests readable by their two people only; privacy settings change only through `set_account_controls`; blocks and bans clear requests; tests prove a stranger is refused posts, files, comments, likes, comment likes and lists of a private account, and that a person tagged on one post (or the tagger of the tag it answers) sees only that post (not if blocked); a person could rewrite the type and sender of their own notifications, now only `is_read` | Live 2026-10-08 (20261008170000) |
| Pre-build review 2026-10-08: a banned person's profile still showed other people padlock squares with tagged people and counts; follow/unfollow and like/unlike loops sent a notice (and push) every time; invite codes could be guessed without limit (`get_invite_preview` works signed out); reporting a post or comment you can't see answered differently from an unknown id, confirming it exists | Low | `get_user_posts` answers `{"locked": true, "items": []}` for a banned owner to anyone else; one follow and one like notice per recipient and sender a day; 20 unknown invite codes an hour per account or address (1000 shared when no address comes through), then code lookups refused (link tokens never; `claim_invite` answers null for an unknown code so the miss is counted); `file_report` answers "that does not exist" for a post or comment you can't see (`can_view_post_id`, staff exempt) | Live 2026-10-08 (20261008180000) |
| Pre-build review 2026-10-08 (app): deleting the app didn't sign you out on iPhone (the keychain keeps the session); usernames went to PostHog (`signup_completed`) and Sentry breadcrumbs; Sentry performance records kept request queries (search text) | Low | A fresh install (no install mark in AsyncStorage) wipes a keychain session left by a deleted app; the account id only in events and breadcrumbs, enforced by a source test (`analyticsPrivacy.test.ts`); `beforeSendTransaction` drops queries from spans | Committed; ships in build 13 |
| Account deletion with a reason (owner feature, 2026-10-13), reviewed before the push: a failed save of the reason would have sent it to Sentry beside the account id; a web address in someone's own words would have become a link in the team's Slack channel; a reason left by a deletion that failed stayed with the live account; the kept row held the exact time, which could be matched to a log | Low | The Sentry report carries no reason; web addresses are broken up and previews are off; unused reasons are cleared every hour; the kept row holds the day only. Tests prove a stranger can read and write neither table, call none of the server's own functions, and that nothing kept or posted names the person | Live 2026-10-13 (20261013100000); app side in OTA 13.54 |
