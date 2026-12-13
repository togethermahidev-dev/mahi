# Mahi staff portal (`staff/`)

A small website, for Mahi staff only, to work through reports: see what was reported, who reported
it and the person's history, and then dismiss it, hide a post, remove a comment, warn, suspend or
(admins) ban. Everything it does goes through the staff calls in `docs/moderation.md`, which is the
contract; every action needs a note and is written to the audit log by the database.

Pages (a sidebar on wide screens, a tab bar along the bottom on phones; works from 360 wide):

- **Overview** (`/`, the home page): new reports, reports being looked at, reports today, people
  suspended or banned now, new reports by reason, and the latest actions. Each box opens the list
  behind it. Counts stop at 200 (shown "200+"), the most one queue call returns.
- **Reports**: filter chips (status, today only, what was reported, reason), a search over names
  and the reported words, newest first. Cards on phones, a table on wide screens.
- **A report**: the post, comment, message or person as reported first; who reported it and why;
  the person's standing and history; the automatic check; then the actions.
- **People**: search; standing badges; everyone suspended or banned now; one person's page with the
  same actions, their history, reports about them and what staff did.
- **Audit log**: sentences ("@joe hid a post by @sam"), filter by who and by action.
- **Settings** (app settings): the server values staff may tune (time to answer a tag, extra time,
  invite lifetime, days before a quiet post, feed lock times, invite and notification limits).
  Everyone sees them; only admins change one, inside its range, with a note, after a confirm step.
  Each change is in the audit log. Version numbers, the update gate and switches are not here.

### Actions can't happen by accident

Actions sit in two boxes: **Safe** (take, dismiss, show again, restore, lift a ban: nobody is
punished, can be undone) and **Serious** (hide, remove, warn, suspend, ban). Each one is three
steps: the button; what happens and who sees it, plus a required note (and days for a suspension);
then a confirm step that names the action and the person and repeats the note ("Yes, ban @sam").
Then a success or failure message. Ban and lift-ban are not shown to moderators, the server action
checks the role again, and the database checks it a third time. The words for every action live in
`lib/present.ts`.

## Run it on your computer

From the repo root:

```sh
pnpm install                          # once, or after pulling new packages
cp staff/.env.example staff/.env.local  # SUPABASE_URL and SUPABASE_ANON_KEY
pnpm dev:staff                        # http://localhost:3001
pnpm build:staff                      # a production build
pnpm lint:staff                       # design-token check + ESLint
pnpm test:staff                       # the staff-role and action rules
```

It talks to the real (production) database, because Mahi has only one. Signing in and looking is
harmless; **every action button changes real people's accounts**.

## Who can get in

Only accounts listed in `staff_users`. Sign-in is an ordinary Mahi email and password; the server
then asks the database `my_staff_role()`. Anyone not on the list is signed straight back out and
never gets past the sign-in page. Every page checks again on the server, and the database refuses
every staff call from non-staff anyway.

The password is not enough: staff then enter a 6-digit code from an authenticator app (Supabase
Auth TOTP, `/login/code`). The first time, that page sets the app up (a QR code, or a key to type
in) and asks for a **one-time set-up code from the owner** (`staff/setup-code.sql`): the database
gives staff rights only to the app that code approved, so someone who learns a staff password
can't set up their own. Only after the code (session level `aal2`) are pages and actions open;
`requireStaff` sends anyone at password-only level back to the code step. Supabase Auth must have
TOTP MFA turned on. Sign-out is the button (a POST from this site); a link can't sign anyone out.

- A wrong password and a right password on an account that isn't staff get the same words, and
  sign-in tries are limited (10 per email and 30 per address every 15 minutes; 10 codes per person).
- 30 minutes with nothing done signs staff out (on the page, and on the server at the next
  request). A request with session cookies but no last-seen time counts as idle too. Signing out
  ends the session on Supabase as well, not just the cookies: when the access token has already
  ended, the refresh token is swapped for a fresh one first so the logout is accepted
  (`lib/revoke.ts`). Saved to a home screen, the portal signs out as soon as it leaves the screen.
- Security headers, including a full content policy, are in `next.config.ts` (tested).

| Role | Can |
| --- | --- |
| Moderator | Everything except ban and unban |
| Admin | Everything |

### Add a staff member (owner)

They need a normal Mahi account first. Then, in a **new migration** (never the dashboard):

```sql
insert into public.staff_users (user_id, role) values ('<their user id>', 'moderator');  -- or 'admin'
```

…and push it the usual way (`scripts/db.sh backup`, then `scripts/db.sh push`). Then make their
set-up code with `staff/setup-code.sql` and give it to them privately. To remove someone, a new
migration that deletes their row. Their next page load signs them out.

## How it's built

- Next.js, server-rendered (not a static export like `web/`). Design values come only from the
  app's tokens through `web/app/tokens.css` (generated by `web/scripts/build-tokens.mjs`); the same
  check (`web/scripts/check-tokens.mjs`) runs on `staff/app` and `staff/components`. Montserrat only (headings Medium).
- Supabase is used **only on the server**: the browser holds two httpOnly cookies (the staff
  member's own session) and never sees a key. Only the public anon key is used; there is no
  service-role key and there must never be one in this app.
- `proxy.ts` refreshes the session; `lib/staff.ts` is the staff check every page runs;
  `lib/guard.ts` holds the role rules, `lib/rpc.ts` maps each button to its staff call, and
  `lib/present.ts` holds the words, groups, times, standing and audit sentences (all tested in
  `lib/*.test.ts`).

## Deploying (owner only)

Not deployed anywhere yet. It goes on Vercel (it runs Next.js on a server; it can't be a static
upload), project **mahi-staff**. The only way to deploy, from the repo root:

```sh
node scripts/deploy-site.cjs staff            # build and check; nothing is sent
node scripts/deploy-site.cjs staff --upload   # the same, then upload (owner only)
```

It builds committed code only, keeps local settings files out of the upload and refuses an upload
that holds any settings file, key or uncommitted file. Never run `vercel deploy` by hand. Settings:

- Root directory `staff` (set on the host project); built from the repo root by the command above.
- Environment variables `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the same public values the app uses).
- Optional `SENTRY_DSN`: server errors go to error reporting (a separate staff project is best). Off while it
  is unset. Server side only, so the browser still talks to nobody else; reports carry the error and the page
  address only, never request contents, cookies or who was signed in (`lib/errorReport.ts`, `instrumentation.ts`).
- The per-address sign-in limit reads the caller's address from a header the host sets itself and
  a caller can't fake: `x-vercel-forwarded-for` or `x-real-ip` on Vercel, `x-nf-client-connection-ip`
  on Netlify. Without one it uses only the last `x-forwarded-for` entry (added by the nearest proxy),
  never the first, which the caller can type (`lib/loginLimit.ts`). On any other host, check which
  header it sets before going live.
- Put it on its own address (for example `staff.mahitechnology.com`) and, if the host allows,
  behind its password or single sign-on as well.

The moderation migrations are live and the three admins (joe.devadmin@, verityadmin@,
maximusadmin@togethermahi.com) are in `staff_users` (2026-10-06); the owner sets their passwords.

Limit: the overview counts and the report search cover the newest 200 reports.
