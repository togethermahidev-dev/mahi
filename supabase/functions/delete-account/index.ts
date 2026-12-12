// delete-account — deletes the signed-in person's account for good (flag account-delete;
// Apple requires in-app deletion).
//
// No body. The caller is whoever the Authorization token belongs to (checked with the auth
// server, not just decoded), and only with a sign-in in the last 5 minutes: an older one is
// refused (403, code "reauth_required"; authorizeDeletion, S-044), so a stolen token or an
// unlocked phone can't delete an account. Steps, in this order (runDeletion in
// _shared/accountDeletion.ts):
//   0. refuse (403, code "banned") a banned or suspended person, before anything is removed, so a
//      ban can't be escaped by deleting (deletionRefusal → can_delete_account; fails closed)
//   1. read Apple's kept refresh token (apple-token), which goes with the account
//   2. delete their auth user with the admin API; ON DELETE CASCADE then removes the profile,
//      posts, likes, comments, tags, follows, chats and messages, notifications, push
//      tokens, points and invites (supabase/tests/account_delete_test.sql). Reports by or about
//      the person stay for staff (links cleared, the username kept in the report). If a ban
//      landed after step 0, the database's trigger refuses this; the check is asked again and the
//      answer is the same 403 "banned". A refused or failed delete has removed nothing, so the
//      app can simply try again
//   3. only then remove their files: posts/{id}/* and avatars/{id}/* (tried 3 times; files left
//      over are logged for staff as "[delete-account] STAFF: ...")
//   4. revoke Apple's access at https://appleid.apple.com/auth/revoke (App Store guideline
//      5.1.1(v)). A failed or impossible revoke is logged and reported back as `apple`
//   5. delete the person and their past events in PostHog (eraseAnalytics). A missing key or a
//      failure is logged for staff and reported back as `analytics`
// Deploy WITH JWT verification (the default). Secrets: the built-in SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY; for step 4 APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY,
// APPLE_CLIENT_ID (optional) — when missing, a kept token can't be revoked (`apple: "not_configured"`);
// for step 5 POSTHOG_PERSONAL_API_KEY (a personal API key with person write access for project
// 130791) — when missing, `analytics: "not_configured"`.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { admin, bearerToken, json } from "../_shared/otp.ts";
import {
  authorizeDeletion,
  deletionRefusal,
  eraseAnalytics,
  POSTHOG_KEY_ENV,
  runDeletion,
} from "../_shared/accountDeletion.ts";
import { APPLE_REVOKE_URL, appleConfig, clientSecret, postToApple, revokeForm, revokePlan } from "../_shared/apple.ts";
import { reportProblem } from "../_shared/problems.ts";

const BUCKETS = ["posts", "avatars"];
const PAGE = 1000;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const db = admin();
    const caller = await authorizeDeletion(bearerToken(req), async (token) => {
      const { data, error } = await db.auth.getUser(token);
      return { userId: data?.user?.id ?? null, failed: !!error };
    });
    if (caller instanceof Response) return caller;
    const { userId } = caller;

    return await runDeletion({
      refusal: () => deletionRefusal(db, userId),
      readAppleToken: () => readAppleToken(db, userId),
      deleteUser: async () => {
        const { error } = await db.auth.admin.deleteUser(userId);
        if (error) console.error("[delete-account] deleteUser failed:", error);
        return !error;
      },
      removeFiles: async () => {
        let ok = true;
        for (const bucket of BUCKETS) ok = (await removeFolder(db, bucket, userId)) && ok;
        return ok;
      },
      revokeApple: (refreshToken) => revokeApple(refreshToken),
      eraseAnalytics: () => eraseAnalytics(userId, Deno.env.get(POSTHOG_KEY_ENV)),
    });
  } catch (err) {
    console.error("[delete-account] error:", err);
    reportProblem("delete-account", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});

// Removes every file directly in {bucket}/{userId}/ (the app never makes deeper folders).
// Lists from the start each round because removed files drop out of the listing. Failures are
// logged with the bucket so staff can find what's left.
async function removeFolder(db: SupabaseClient, bucket: string, userId: string): Promise<boolean> {
  for (;;) {
    const { data: files, error } = await db.storage.from(bucket).list(userId, { limit: PAGE });
    if (error) {
      console.error(`[delete-account] STAFF: list ${bucket}/${userId} failed:`, error);
      return false;
    }
    const paths = (files ?? []).filter((f) => f.id).map((f) => `${userId}/${f.name}`);
    if (paths.length === 0) return true;
    const { error: removeError } = await db.storage.from(bucket).remove(paths);
    if (removeError) {
      console.error(`[delete-account] STAFF: remove from ${bucket}/${userId} failed:`, removeError);
      return false;
    }
  }
}

// Reads the kept Apple refresh token before the account (and so the row) goes. "failed" when
// it can't be read: the deletion still goes ahead and the app reports it.
async function readAppleToken(db: SupabaseClient, userId: string): Promise<string | null | "failed"> {
  try {
    const { data, error } = await db.from("apple_tokens").select("refresh_token").eq("user_id", userId)
      .maybeSingle();
    if (error) {
      console.error("[delete-account] apple_tokens read failed:", error.message);
      return "failed";
    }
    return (data?.refresh_token as string | undefined) ?? null;
  } catch (err) {
    console.error("[delete-account] apple_tokens read error:", err instanceof Error ? err.message : err);
    return "failed";
  }
}

// Revokes the kept Apple refresh token, if any. Never throws: the result ("revoked" | "skip" |
// "not_configured" | "failed") goes back to the app, which reports anything but revoked/skip.
async function revokeApple(refreshToken: string | null): Promise<string> {
  try {
    const cfg = appleConfig((k) => Deno.env.get(k));
    const plan = revokePlan({ refreshToken, configured: cfg !== null });
    if (plan === "not_configured") console.error("[delete-account] Apple secrets missing; token not revoked");
    if (plan !== "revoke" || !cfg || !refreshToken) return plan;

    const res = await postToApple(APPLE_REVOKE_URL, revokeForm(cfg, await clientSecret(cfg), refreshToken));
    if (res.ok) return "revoked";
    console.error("[delete-account] Apple revoke refused:", res.status, res.json.error ?? "");
    return "failed";
  } catch (err) {
    console.error("[delete-account] Apple revoke error:", err instanceof Error ? err.message : err);
    return "failed";
  }
}
