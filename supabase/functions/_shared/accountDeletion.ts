// delete-account's ban check (review 2026-12-12, S-016). A banned or suspended person may not
// delete their account: deleting would wipe the ban with it and let them sign up again clean.
// public.can_delete_account (migration 20261212100000_reports_survive_deletion) answers false
// for profiles.is_banned (bans and live suspensions); a before-delete trigger on profiles is
// the backstop. Staff who need to erase a banned account lift the ban first.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { json } from "./otp.ts";

export const BANNED_MESSAGE =
  "Your account is suspended or banned, so it can't be deleted right now. Contact support.";

// The answer to send back instead of deleting, or null when deletion may go ahead. Fails
// closed: anything but a clear true from the database stops it.
export async function deletionRefusal(db: SupabaseClient, userId: string): Promise<Response | null> {
  const { data, error } = await db.rpc("can_delete_account", { p_user: userId });
  if (error || typeof data !== "boolean") {
    console.error("[delete-account] ban check failed:", error ?? data);
    return json({ error: "Couldn't delete your account. Please try again." }, 500);
  }
  return data ? null : json({ error: BANNED_MESSAGE, code: "banned" }, 403);
}

// ---- Who may delete: a recent sign-in (review 2026-12-12, S-044) ----
// A valid token is not enough: a stolen token or an unlocked phone could delete an account for
// good. The token must come from a sign-in in the last 5 minutes (the app asks for the password,
// or Apple/Google, again right before deleting). `iat` alone isn't proof, because a background
// refresh issues a new token with a new iat; the auth server keeps the sign-in time in `amr`
// across refreshes, so both must be recent. Anything missing or unreadable is refused.
export const REAUTH_REQUIRED = "reauth_required";
export const REAUTH_WINDOW_S = 5 * 60;
/** Clock drift allowed for a token issued "in the future". */
const SKEW_S = 60;
export const REAUTH_MESSAGE = "For your safety, confirm it’s you again, then try again.";
const SIGN_IN_AGAIN = "Log in again, then try again.";

function tokenClaims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replaceAll("-", "+").replaceAll("_", "/");
    const claims = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return claims && typeof claims === "object" ? claims as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** True when the token was issued, and its sign-in made, within the window. */
export function signedInRecently(token: string, nowMs: number): boolean {
  const claims = tokenClaims(token);
  if (!claims) return false;
  const nowS = nowMs / 1000;
  const recent = (t: unknown) =>
    typeof t === "number" && Number.isFinite(t) && t <= nowS + SKEW_S && nowS - t <= REAUTH_WINDOW_S;
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const times = amr.map((a) => (a && typeof a === "object" ? (a as { timestamp?: unknown }).timestamp : null))
    .filter((t): t is number => typeof t === "number");
  return recent(claims.iat) && times.length > 0 && recent(Math.max(...times));
}

/**
 * The caller of delete-account: their id, or the reply to send instead. `getUser` asks the auth
 * server (the token is checked there, not just decoded) before the sign-in time is read.
 */
export async function authorizeDeletion(
  token: string | null,
  getUser: (token: string) => Promise<{ userId: string | null; failed: boolean }>,
  nowMs = Date.now(),
): Promise<{ userId: string } | Response> {
  if (!token) return json({ error: SIGN_IN_AGAIN }, 401);
  const { userId, failed } = await getUser(token);
  if (failed || !userId) return json({ error: SIGN_IN_AGAIN }, 401);
  if (!signedInRecently(token, nowMs)) return json({ error: REAUTH_MESSAGE, code: REAUTH_REQUIRED }, 403);
  return { userId };
}

// ---- The order of a deletion (review 2026-12-12) ----
// A ban can land between the check above and the delete. So nothing that can't be undone happens
// before the account itself is gone: the auth user is deleted first (the database's before-delete
// trigger refuses it for a banned profile, and the auth server then answers only "database
// error", so the check is asked again to tell a ban apart); only after that are the photos
// removed, Apple's access revoked and the analytics erased. A refused delete has touched nothing,
// so the app can simply try again, and an account is never left half deleted.

export type AnalyticsErase = "erased" | "not_configured" | "failed";

export interface DeletionSteps {
  /** deletionRefusal for this person: a reply to send instead, or null. */
  refusal(): Promise<Response | null>;
  /** Apple's kept refresh token (it goes with the account, so it's read first), or "failed". */
  readAppleToken(): Promise<string | null | "failed">;
  /** Deletes the auth user (every row cascades). False when it was refused or failed. */
  deleteUser(): Promise<boolean>;
  /** Removes every file the person uploaded. False when some couldn't be removed. */
  removeFiles(): Promise<boolean>;
  /** Revokes Apple's access with the token read before ("revoked" | "skip" | ...). */
  revokeApple(token: string | null): Promise<string>;
  /** Deletes the person and their past events from analytics. */
  eraseAnalytics(): Promise<AnalyticsErase>;
}

const FILE_TRIES = 3;

export async function runDeletion(steps: DeletionSteps): Promise<Response> {
  const refusal = await steps.refusal();
  if (refusal) return refusal;

  const appleToken = await steps.readAppleToken();

  if (!(await steps.deleteUser())) {
    const now = await steps.refusal();
    if (now) return now;
    return json({ error: "Couldn't delete your account. Please try again." }, 500);
  }

  // The account is gone; from here every step is tried and logged, and none undoes the deletion.
  let filesGone = false;
  for (let i = 0; i < FILE_TRIES && !filesGone; i++) {
    filesGone = await steps.removeFiles().catch((err) => {
      console.error("[delete-account] remove files error:", err instanceof Error ? err.message : err);
      return false;
    });
  }
  if (!filesGone) {
    console.error("[delete-account] STAFF: account deleted but some files are left; remove them by hand");
  }

  const apple = appleToken === "failed" ? "failed" : await steps.revokeApple(appleToken);
  const analytics = await steps.eraseAnalytics();
  return json({ deleted: true, apple, analytics });
}

// ---- Erasing analytics (S-034: the delete screen promises nothing else is kept) ----
// PostHog's person delete (https://posthog.com/docs/privacy/data-deletion): bulk_delete by the
// account id (the app's only distinct id, see ui/src/lib/analytics.ts), with the person's past
// events and recordings. Events are cleared by PostHog in the background, usually within days.
// Needs a personal API key with person write access in the secret POSTHOG_PERSONAL_API_KEY. A
// missing key or a failure never stops the deletion: it's written to this function's log
// ("[delete-account] STAFF: analytics not erased ...", with the account id so staff can erase it
// by hand in PostHog) and answered as `analytics` to the app.
export const POSTHOG_API_HOST = "https://eu.posthog.com";
export const POSTHOG_PROJECT_ID = "130791";
export const POSTHOG_KEY_ENV = "POSTHOG_PERSONAL_API_KEY";

export async function eraseAnalytics(
  userId: string,
  key: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<AnalyticsErase> {
  const staffLog = (why: string) =>
    console.error(`[delete-account] STAFF: analytics not erased for deleted account ${userId}: ${why}`);
  if (!key) {
    staffLog(`${POSTHOG_KEY_ENV} is not set`);
    return "not_configured";
  }
  try {
    const res = await fetchFn(`${POSTHOG_API_HOST}/api/projects/${POSTHOG_PROJECT_ID}/persons/bulk_delete/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ distinct_ids: [userId], delete_events: true, delete_recordings: true }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.json().catch(() => null) as { deletion_errors?: unknown } | null;
    const errors = body?.deletion_errors;
    const hasErrors = Array.isArray(errors)
      ? errors.length > 0
      : !!errors && typeof errors === "object" && Object.keys(errors).length > 0;
    if (res.ok && !hasErrors) return "erased";
    staffLog(`PostHog answered ${res.status} ${JSON.stringify(errors ?? body ?? "").slice(0, 300)}`);
    return "failed";
  } catch (err) {
    staffLog(err instanceof Error ? err.message : String(err));
    return "failed";
  }
}
