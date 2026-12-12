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
