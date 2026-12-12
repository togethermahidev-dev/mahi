# Adding a Full-Stack Feature

This is the canonical recipe for adding one feature end-to-end. **Copy the referenced files as
templates** so you never invent structure — every full-stack feature in Mahi follows the same
5-layer path (see the Layering Contract in [architecture.md](./architecture.md#layering-contract)).

Worked example: a **"saved posts / bookmarks"** feature.

> Dependency direction is strictly downward: `screen → hook → store → api → supabase`.
> The only legal sideways import is store→store for a documented cross-store effect.

---

## 1. Database (do this first)

Create the table with RLS on, then `revoke all … from anon, authenticated` and grant back only what
the feature needs ([security.md](./security.md)). Writes that carry any rule go through a
`SECURITY DEFINER` RPC that takes the caller from `auth.uid()`, sets `search_path` and revokes execute
from `public, anon` (mirror `set_following`). A plain owner-only row with no rules (a bookmark) may be a
direct insert/delete, with an owner-scoped policy and a column grant, never a whole-table grant.

RLS and definer functions are the only authorization layer (there is no backend server), and anyone
can make an account: the pgTAP test must show a signed-in stranger is refused, not only that the owner
path works.

Schema changes go **only** through a migration file (`supabase migration new <name>`) with a matching
`supabase/rollbacks/<name>.rollback.sql` and a pgTAP test in `supabase/tests/` — red before the
migration, green after (`scripts/db.sh local`). Never the dashboard SQL editor. Applying it to
production is the owner's step ([supabase/README.md](../supabase/README.md)). Then regenerate types:

```bash
npx supabase gen types typescript --project-id <id> > ui/src/types/database.ts
```

## 2. API — copy `ui/src/api/follows.ts`

Create `ui/src/api/bookmarks.ts`. For a write through an RPC (§1), mirror `setFollowing`: one
`supabase.rpc(...)` call that writes and hands back the committed state, unwrapping `data[0]`. Only the
plain owner-only direct write that §1 allows uses `.insert` / `.delete` on the table. Either way return
the **standard contract** `{ data: T | null, error: Error | null }` (wrap any Postgrest error via
`new Error(error.message, { cause: error })`). Reads mirror `getFollowData`. Pure and stateless — no
React, no Zustand.

Barrel-export it: add `export * from './bookmarks';` to `ui/src/api/index.ts`.

## 3. Store — copy `ui/src/store/followStore.ts` (the canonical optimistic + realtime template)

Create `ui/src/store/bookmarkStore.ts`. Mirror exactly:

- `Record<string, boolean>` keyed state (`bookmarkedByMe`), like `followingByMe`.
- A `loadX` action that calls the API and `set()`s.
- A `toggleX` **optimistic** action: snapshot prev state → optimistic `set()` → `await api` → on error
  `console.log('[bookmarkStore] ...', error.message)` + roll back to the snapshot + `return { error }`.
- If realtime is needed, copy `subscribeToFollows` verbatim — the **module-level `Map` + `refCount`**
  channel registry and the unsubscribe closure are the pattern. **Never put channels in `set()` state.**
- A `reset()` that removes all channels and clears state.

Export it from `ui/src/store/index.ts` (follow the `export { useFollowStore } from './followStore';` line).

> ⚠ **CRITICAL — the step most often forgotten:** add `useBookmarkStore.getState().reset()` to the
> sign-out branch in `ui/App.tsx` (the `else` block alongside the other store resets). Omitting it leaks the
> previous user's state + live realtime channels into the next account on the same device — this was a
> real bug (`socialStore` shipped without it).

## 4. Hook — copy `ui/src/hooks/useNotifications.ts`

Create `ui/src/hooks/useBookmarks.ts`. Keep it **thin**: read `userId = useAuthStore(s => s.user?.id)`,
select store state, run a `[userId]`-keyed `useEffect` that `subscribe`s and returns `unsubscribe`, and
return `{ items, isLoading, toggle }` delegating to `useBookmarkStore.getState()` actions. **No business
logic in the hook** — it owns subscription lifecycle only.

## 5. Flag — add `saved-posts`

Add the key to `FEATURE_FLAGS` in `ui/src/lib/featureFlags.ts`, list it in [feature-flags.md](./feature-flags.md),
and gate the UI with `useFeatureFlag('saved-posts')`. Ask the owner to create it in PostHog at 100%
**before** the update ships — a key missing from PostHog reads as off once flags load.

## 6. UI — wire into a screen

Call `const { bookmarkedByMe, toggle } = useBookmarks()` and render the optimistic state. **Surface the
`{ error }`** the store action returns (don't swallow it). Every colour, size, spacing, radius, font,
opacity (`ALPHA`), animation (`DURATION`, `SPRING`), swipe (`SWIPE`), wait (`WAIT`) and layout share
(`LAYOUT`) comes from `ui/src/constants/tokens.ts` / `fonts.ts` — add a token if one is missing (the token
tests fail on raw values). Text is Montserrat only (headings Medium), through the named styles: spread ONE
`TYPOGRAPHY` style by role (`...TYPOGRAPHY.body`; emoji `GLYPH`, a one-line field `FIELD_TEXT`), never a size,
face, line height, letter spacing, `fontWeight` or `fontStyle` typed in a screen, no italic, and only
characters Montserrat can draw (`typography.test.ts`, `fonts.test.ts`). Colours that follow light/dark come from
`useAppTheme()` (or `themeColors(dark)`). Sentence-case labels, pop-ups and menus (`sentenceCase.test.ts`).
Put pure UI rules (wording, thresholds) in `ui/src/lib/` with a Jest test. A bottom-anchored sheet or composer ends with `<KeyboardInset />`; pop-ups are native page sheets.

## 7. Verify (red → green)

- `pnpm typecheck`, `pnpm test` and `pnpm lint` pass. (Prove the gate works: inject a failure, see it go red, then revert.)
- Optimistic path **and** rollback path: kill the network, confirm the UI reverts.
- Sign out → sign in as a different user → confirm **no state leaks** (this is what the `reset()` wiring guarantees).

---

### Reference map

| Layer | Copy this file |
|---|---|
| API shape | `ui/src/api/follows.ts` |
| Optimistic store | `ui/src/store/followStore.ts` |
| Realtime registry | `followStore.subscribeToFollows` (module-level `Map` + ref-count) |
| Thin hook (no subscription) | `ui/src/hooks/useFeed.ts` |
| Thin hook (with subscription) | `ui/src/hooks/useNotifications.ts` |
| Sign-out reset wiring | `ui/App.tsx` sign-out `else` block |
| Env access | `ui/src/lib/env.ts` (never read `process.env` directly) |
| Flag | `ui/src/lib/featureFlags.ts` + `useFeatureFlag` |
| Styles | `ui/src/constants/tokens.ts`, `ui/src/constants/fonts.ts`, `themeColors` in `ui/src/hooks/useAppTheme.ts` |
| Migration + rollback + test | `supabase/migrations/20261001100000_password_reset_codes.sql`, its rollback and `supabase/tests/password_reset_codes_test.sql` |
