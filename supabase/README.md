# supabase/

Version-controlled backend for Mahi: schema, RLS, RPCs, triggers, storage, realtime, and Edge Functions.
Production project: `pzepodsppqtvptzmwxzs` (free plan, eu-west-2). There is no separate test database;
see decision #13 in [docs/decisions.md](../docs/decisions.md).

## Migrations (`migrations/`)

The files are production's own migration history, downloaded from
`supabase_migrations.schema_migrations` on 2026-09-17 (31 files, `20260224124711` to
`20260625080354`), plus `20260917105120_reconcile_drift.sql`, which records the `avatars` bucket and
policies that had been created in the dashboard. Every live table, column, function, trigger, policy,
index and bucket was checked against these files; nothing else was missing.

Every later migration through `20261008150000_security_hardening_live` is live on production
(checked against prod 2026-10-08, backup `20261008093204`).
**Pushed 2026-10-08:** `20261008140000_first_workout_no_tags` — the first workout needs no tags,
whether or not it answers a tag (`create_post`: `when v_first_post then 0`); later posts still need
a live tag and 3 friends. Test `tests/first_workout_no_tags_test.sql`. Replaced on 2026-10-09 by
`20261009100000_first_post_tag_and_post_points`: the first post tags exactly 1
(`app_config.first_post_tags`; 0 brings this rule back).
**Pushed 2026-10-08 (live Supabase check):** `20261008150000_security_hardening_live` —
follows change only through `set_following` (direct insert/delete rules and grants gone;
`notify_on_follow` skips blocked pairs and banned followers); `profiles.avatar_url` must be this
project's public avatars address in the person's own folder; avatar files listable only by their
owner (bucket stays public); `get_message_reactions` / `react_to_message` signed-in only; anon has
no table rights in `public` and authenticated no truncate/references/trigger (also for new
tables); reports only through `report_*` (direct insert rule and grant gone); `answered_by_post` /
`post_invites` internal. Phones on an app older than OTA 12.20 follow by writing the table, so
their Follow button stopped working when this went live (no store users before launch). Test
`tests/security_hardening_live_test.sql`, undo `rollbacks/20261008150000_security_hardening_live.rollback.sql`.
**Pushed 2026-10-08 (security review):** `20261008100000_security_hardening` — posts
and their photos follow the feed rule (own, staff, or `can_view_post`), the `posts` bucket is
private, likes/comments/`toggle_like` only on posts you can see, `get_feed_posts` revoked, no
direct writes to `posts` / `post_tags`, no tag notification across a block or from a banned
person, profile inserts limited to the sign-up columns, email sign-ups need complete-signup's
`app_metadata.signup_via` marker, `revoke_user_sessions` (server only), `message_reactions_json`
internal, `get_suggested_follows` answers for `auth.uid()`. Then
`20261008110000_staff_confirmed_email` — staff rows of unconfirmed accounts removed and
`staff_role` / `is_staff` require a confirmed email; `20261008120000_comment_like_visibility` and
`20261008130000_security_followups` (sign-up stamp, report copies staff-only, comment-like lists
follow the post). Deploy `complete-signup` before the push and `reset-password` / `check-email`
after it. Tests `tests/security_hardening_test.sql`, `tests/staff_confirmed_email_test.sql`,
`tests/comment_like_visibility_test.sql`, `tests/security_followups_test.sql`; undo in `rollbacks/`.
`posthog_reader` (from `20261007160000_founder_stats`) is created no-login; on production it has
LOGIN (checked 2026-10-08).
**Pushed 2026-10-08:** `20261008160000_drop_dead_functions` — drops `get_feed_posts`
(revoked from everyone by `20261008100000`; the app reads `get_feed`) and `format_wait` (pushes use
`format_duration`); nothing calls either. Test `tests/drop_dead_functions_test.sql` (also updated:
`tests/signed_in_reads_test.sql`, `tests/security_hardening_test.sql`), undo
`rollbacks/20261008160000_drop_dead_functions.rollback.sql`.
**Pushed 2026-10-08 (backup `20261008111227`, checked against prod):** `20261008170000_private_accounts` — public and private accounts
and Controls (decisions #119–#124): `profiles.is_private` / `posts_visibility` / `tag_permission` /
`privacy_chosen_at` (existing profiles stamped, stay public; workouts start at `followers` for
existing and new profiles, so nobody is opened up; changed only through
`set_account_controls`); `follow_requests` (+ internal `follow_request_notices`); `set_following`
answers `status` and `is_private` (drop + create); new `respond_follow_request`, `remove_follower`,
`get_follow_requests`, `set_account_controls`; `get_follow_data` answers only for the caller and adds
`requested` / `is_private`; `can_view_post` follows the workouts setting (feed lock on top), so
posts, files, likes, comments and comment likes follow; `get_feed` / `get_user_posts` (`restricted`);
follow lists closed by the owner's setting (`follows_select`, `can_see_follow_lists`, `get_friends`);
`create_post` / `invite_to_tag` / `search_tag_people` / `match_contacts` (`tag_mode`);
`get_suggested_follows` adds `is_private` / `requested` (drop + create), skips banned people and
counts only follows the caller may see; `follow_requests` keyed by a random id; accepting a
tag request no longer makes follows; `claim_invite` general invite from a private account = request;
`follow_request` / `follow_accepted` notices and pushes (`notifications.follow_request` marks an
`invite_joined` whose claimer's follow is a request; the app may update only `is_read` on
notifications); someone tagged on a post, and the tagger of the tag a post answers, always see that
post (`tag_shows_post`, `can_view_post_for`; blocks, bans and the feed lock still win); blocks and
bans clear requests. Tests
`tests/private_accounts_test.sql`, `tests/controls_test.sql`, `tests/tagged_post_visibility_test.sql` (also updated:
`tests/comment_like_visibility_test.sql`, `tests/feed_lock_test.sql`, `tests/follow_back_test.sql`,
`tests/mutual_follow_wording_test.sql`, `tests/push_deadline_wording_test.sql`,
`tests/security_followups_test.sql`, `tests/security_hardening_test.sql`,
`tests/tag_challenges_test.sql`, `tests/tag_feed_pushes_test.sql`, `tests/tag_slots_test.sql`), undo
`rollbacks/20261008170000_private_accounts.rollback.sql`. Phones without the app update read
`requested` as not following until the OTA.
**Pushed 2026-10-08 (backup `20261008114607`, checked against prod):** `20261008180000_prebuild_hardening` —
`get_user_posts` shows nobody else anything for a banned owner (`{"locked": true, "items": []}`, no
padlock squares); `notify_on_follow` / `notify_on_like` send one notice per recipient, sender and kind
a day (block, ban and approval skips stay); invite codes: 20 unknown codes an hour per caller (the
account, or the address when signed out) in `auth_rate_limits` (action `invite_code_miss`), then
`get_invite_preview` / `claim_invite` refuse code lookups with 22023 'too many tries, try again
later'; signed out with no usable address everyone shares `ip:unknown`, capped at 1000 an hour
(32-character link tokens are never limited; `claim_invite` now answers null for an unknown
code, because an error would roll the count back — the app only claims invites its preview found);
`file_report` answers 'that does not exist' for a post or comment the reporter can't see
(`can_view_post_id`; staff exempt). New internal helper `invite_code_limit`. Test
`tests/prebuild_hardening_test.sql` (also updated: `tests/moderation_test.sql` turns the feed lock
off, `tests/security_followups_test.sql` reports as a follower), undo
`rollbacks/20261008180000_prebuild_hardening.rollback.sql`.
Still held back: `deferred/contract_points.sql`, which drops the profile's `points` column once
every phone has the Mahi points update. (`contract_messages` is live as migration
`20261007111029_contract_messages`; `contract_posting` and `private_bucket` became
`20261008100000_security_hardening`.)

Latest production migration: `20261013100000_account_deletion_reasons` (live, checked against prod
2026-10-13): a deleted account leaves one row with nothing that says who
(`account_deletions`: day, reason, their words, account age in four steps, had posted), written by a
trigger on `profiles`; `set_account_deletion_reason` leaves the reason first; the row is posted to
Slack through pg_net when the Vault secret `account_deletions_slack_url` is set; unused reasons are
cleared hourly (pg_cron). Tests `tests/account_deletion_reasons_test.sql`,
`tests/live/account_deletion_slack_test.sql`; undo
`rollbacks/20261013100000_account_deletion_reasons.rollback.sql`. Between it and the one below:
`20261009120000_feed_lock_reason`, `20261010100000_share_post_in_message`, `20261010110000_profile_bio`,
`20261010120000_migration_log_comment_wording` (all live).

Before those, `20261009110000_tag_join_push_username` (live, checked against prod
2026-10-09): the joined-from-your-tag push names the person by @username. Before it
`20261009100000_first_post_tag_and_post_points` (live 2026-10-09; before that
`20261008180000_prebuild_hardening`): the first post tags exactly 1 (`app_config.first_post_tags`;
0 brings back the old rule), deleting a post takes its point back (`posts.earned_point`), the feed
shows who a post answered (`answered_taggers`) and Invited initials for unjoined link slots
(`pending_invites`), and it adds the joined-from-your-tag push. Tests
`tests/first_post_one_tag_test.sql`, `tests/delete_post_point_test.sql`,
`tests/feed_tag_people_test.sql`, `tests/tag_joined_push_test.sql`; undo
`rollbacks/20261009100000_first_post_tag_and_post_points.rollback.sql` and
`rollbacks/20261009110000_tag_join_push_username.rollback.sql`. Note on
`20261008150000_security_hardening_live`: its header names the undo file
`rollbacks/20261008140000_…`; the file is `rollbacks/20261008150000_security_hardening_live.rollback.sql`
(the migration is applied, so its header stays as it is).

Rules (enforced by the project's local guard hook):

- Create migrations with `supabase migration new <name>` (14-digit timestamp prefix, newest last).
  Never edit a migration once it has been pushed; add a new one.
- The name says what changes in the database (e.g. `delete_post_point`), never who asked for it: no
  people's names, no words like answers or round (owner, 2026-10-09).
- Each migration has an undo script in `rollbacks/<same name>.rollback.sql` and a pgTAP test in
  `tests/`.
- Production changes only through `scripts/db.sh` (no Docker needed; the free plan has no automatic
  backups):
  - `scripts/db.sh backup` — schema + data dump into `backups/` (gitignored — it holds user data).
    The guard refuses a push without a backup under 60 minutes old.
  - `scripts/db.sh local` — first check, no password needed: replays every migration on a
    throwaway local Postgres 17 (Supabase stand-ins in `tests/local/stubs.sql`; needs
    `brew install postgresql@17` and pgTAP built against it) and runs all tests.
  - `scripts/db.sh try <migration.sql> <test.sql>` — dry run: applies the migration and runs its
    test in one transaction on production, then rolls everything back. Do this before every push.
  - `scripts/db.sh push --dry-run`, then `scripts/db.sh push`.
  - `scripts/db.sh test` — runs `tests/*.sql` with `psql`; every file is `begin; … rollback;`.
  - `tests/live/` — tests that need the real Vault and pg_net (the local stand-ins have neither), so
    `local` and `test` skip them: name them in a `try` (`tests/live/account_deletion_slack_test.sql`
    checks the Slack message a deleted account queues; nothing is sent, it all rolls back).
- The script reads the database password from `~/.pgpass` (the owner adds it; never committed):
  `aws-1-eu-west-2.pooler.supabase.com:5432:postgres:postgres.pzepodsppqtvptzmwxzs:<password>`

Badly named files (kept: they have run on production, and renaming one breaks the history check):

- `20261006200000_maximus_answers.sql` — one-day wait before re-inviting the same person
  (`enforce_tag_invite_cooldown` trigger), `profiles.has_posted_before` with its
  `remember_post_created` trigger, `reactive_posting_open` reading that mark, and `delete_post`.
- `20261007160000_founder_stats.sql` — the `stats` views (activity, daily actions, active people,
  retention, activation, lifecycle) and the read-only `posthog_reader` role that can see only them.

The build plan is [docs/tag-loop-plan.md](../docs/tag-loop-plan.md).

## Edge Functions (`functions/`)

| Function | Purpose |
|---|---|
| `send-otp` | `{ email, purpose? }`. Makes a 6-digit code **server-side**, stores `sha256(code)` + expiry in `otp_codes`, emails it via Resend from `noreply@mahitechnology.com`. No purpose (old builds) or `'signup'`: a sign-up code, as before. `'login'` (since `20261213200800_log_in_codes`): a log-in code is stored for every valid email (so the limits answer alike) and emailed ("Your Mahi log-in code") only when an account has that email, in the background; the answer is `{ sent: true }` either way and never waits for the email. Limits (`issue_code`, one call): 1/min and 5/hour per email per kind of code, 5/min and 30/hour per network address (log-in codes under their own action), 500 code emails an hour overall. Deploy with `--no-verify-jwt`. |
| `verify-otp` | Checks a typed sign-up code (5 tries, one atomic update per try) and stamps `verified_at` on a match. |
| `complete-signup` | Creates the confirmed auth user only for a sign-up code `verify-otp` accepted in the last 30 minutes; its tries count against the code's same 5 (`tryVerifiedCode`). The user carries `app_metadata.signup_via = 'complete-signup'`, which the sign-up hook requires, and `terms_accepted_at` when the app says the Terms were agreed. This build sends `{ email, code, age, terms_accepted }`: the account has **no password**, an age that isn't a whole number from 13 to 120 is refused before the code is tried (`age_required` / `under_13` / `invalid_age`), and the answer is `{ token_hash }`, a one-time sign-in token from `auth.admin.generateLink({ type: 'magiclink' })` (never emailed) that the app trades with `supabase.auth.verifyOtp({ token_hash, type: 'email' })`. Old builds send `{ email, password, code, date_of_birth }` and get the old answer `{ ok, user }`; their date of birth is still required and checked (`date_of_birth_required` / `under_13` / `invalid_date_of_birth`). Deploy with `--no-verify-jwt`. |
| `login-with-code` | `{ email, code }`. Logs in to an existing account with a log-in code from `send-otp`: one try at the latest open `'login'` code (5 tries a code, 15 a day per email per network address and 100 from all, 5/min and 10/hour per address), then `{ token_hash }` as `complete-signup`. A wrong code, no account, a banned account (`banned_until` ahead) and bad input all get the one answer `Invalid or expired code`. Deploy with `--no-verify-jwt`. |
| ~~`check-email`~~ | Removed (review 2026-12-13): it told anyone whether an email has an account. complete-signup answers 409 `email_exists` instead. The owner deletes it from the live project. |
| `send-push` | Push outbox sender, called by pg_cron every minute once the Vault secrets `send_push_url` and `send_push_secret` exist. **Not deployed yet** — the owner's steps are in `docs/go-live-runbook.md` ("Switching push notifications on"). Deploy with `--no-verify-jwt`; the gate is the `X-Internal-Secret` header (`SEND_PUSH_SECRET`). |
| `send-reset-code` | Password reset: same as `send-otp` but stores the code with `purpose = 'reset'`. Answers and works the same whether or not the email has an account. |
| `reset-password` | Checks a reset code (5 tries), then sets the new password with the admin API and signs every session out (`revoke_user_sessions`). Same password rule as sign-up. |
| `delete-account` | Deletes the caller's photos (`posts/{id}/`, `avatars/{id}/`), then their auth user; every table cascades. Deployed **with** JWT verification. |
| `didit-session` | Identity check, step 1: for the signed-in caller (token checked), creates a Didit session (`POST https://verification.didit.me/v3/session/`, `vendor_data` = user id), stores a `pending` row and returns the session token. Already approved → no new session; at most 5 a day. **Not deployed.** Deploy **with** JWT verification. Secrets `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID`. |
| `didit-webhook` | Identity check, step 2: Didit calls it on each status change. Checks the HMAC signature (`X-Signature` or `X-Signature-V2`, `X-Timestamp` within 5 minutes) with `DIDIT_WEBHOOK_SECRET`, then records the status (repeats and late events are harmless; statuses only, no personal details). **Not deployed.** Deploy with `--no-verify-jwt`. |
| `moderate-content` | The automatic check of new posts and comments (docs/moderation.md). Called only by pg_cron (`invoke_moderate_content`, every minute while checks wait) once the Vault secrets `moderate_content_url` and `moderate_content_secret` exist; the gate is the `X-Internal-Secret` header (`MODERATE_CONTENT_SECRET`). Without `OPENAI_API_KEY` it checks nothing and logs it. **Not deployed.** Deploy with `--no-verify-jwt`. |

Didit pieces live in `functions/_shared/didit.ts` (`deno test functions/_shared/didit_test.ts`).
Sign-up, reset and log-in codes share `otp_codes`, kept apart by `purpose` (migrations
`20261001100000_password_reset_codes`, `20261213200800_log_in_codes`); the sign-up hook reads only
sign-up codes, so a log-in code can never make an account. The sign-up and log-in flows live in
`functions/_shared/signIn.ts` (tests `signIn_test.ts`). Shared code lives in `functions/_shared/otp.ts` and
`functions/_shared/email.ts` (`deno test functions/_shared/`). The code email's colours, sizes and
font come from `functions/_shared/emailTokens.ts`, generated from the app's tokens by
`pnpm tokens:email` — never edit it by hand; `pnpm test:scripts` fails when it drifts. The
Before User Created auth hook `hook_require_verified_signup` (migration `20260923230000_signup_codes`)
refuses email sign-ups without a fresh `verified_at` and (from `20261008100000_security_hardening`)
without `app_metadata.signup_via = 'complete-signup'`, which closes the public sign-up endpoint.
(Supabase Auth does not run this hook for admin-API users, so complete-signup never meets it.) Since
`20261213200100_third_party_sign_up_refused` it also refuses a NEW account from Apple or Google
sign-in (that path checks no age or terms); existing accounts still sign in with them. It is
switched on in the Dashboard (Authentication → Hooks), not by the migration.

Required function secrets: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` (`send-push` adds `SEND_PUSH_SECRET`).
All functions except `delete-account` and `didit-session` run `verify_jwt: false` (deploy with
`--no-verify-jwt`); those two keep JWT verification on. `didit-webhook` is reached by Didit at
`https://pzepodsppqtvptzmwxzs.supabase.co/functions/v1/didit-webhook` once deployed. Deployed versions (checked against prod 2026-10-01): `send-otp` v18, `verify-otp` v2,
`complete-signup` v7, `send-reset-code` v1, `reset-password` v1, `delete-account` v1. `check-email` is live (its
source is in `functions/check-email`). Deploys are the owner's; the CLI needs `SUPABASE_ACCESS_TOKEN` set to a Mahi token.
