// Shared pieces of the emailed-code flows: sign-up (send-otp, verify-otp, complete-signup), log-in
// (send-otp with purpose 'login', login-with-code; their flows are in signIn.ts) and password
// reset (send-reset-code, reset-password).
// Codes live hashed in public.otp_codes; see migration 20260923230000_signup_codes.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";

export const MAX_ATTEMPTS = 5;
// How long a code works; issue_code (20261213200000_code_send_limits) stores the same 10 minutes.
export const CODE_TTL_MS = 10 * 60 * 1000;
// complete-signup and hook_require_verified_signup both allow 30 minutes after verify-otp.
export const VERIFIED_WINDOW_MS = 30 * 60 * 1000;
// complete-signup puts this in the new user's app_metadata. hook_require_verified_signup refuses
// an email sign-up without it (migration 20261008100000_security_hardening), so the public
// sign-up endpoint, which can't set app_metadata, stays closed even inside the 30 minutes.
export const SIGNUP_VIA = "complete-signup";
export const INVALID_CODE = "Invalid or expired code";
// Tries a day per email from one network address: 10 (take_code_try; 20261213200900_code_requests).
// Other networks never count, so a stranger can't lock anyone out; each try meets only the code of
// its own request (see CodeRequest), so guessing stays near 1 in 100,000 a day per network.
export const TOO_MANY_TRIES = "Too many tries. Please try again tomorrow.";

// The server's key: the new secret key when the runtime has one (SUPABASE_SECRET_KEYS, a JSON
// dictionary keyed by key name; "default" first), else the old SUPABASE_SERVICE_ROLE_KEY, so the
// functions keep working once the old keys are switched off.
export function serverKey(get: (name: string) => string | undefined): string {
  try {
    const keys = JSON.parse(get("SUPABASE_SECRET_KEYS") ?? "");
    if (keys && typeof keys === "object") {
      const key = [keys.default, ...Object.values(keys)].find((v) => typeof v === "string" && v);
      if (key) return key as string;
    }
  } catch { /* no usable new key: fall back */ }
  return get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

// The one server client every function uses (full rights; never sent to the app).
export function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL") || "", serverKey((k) => Deno.env.get(k)));
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// No characters that could break out of an email header or a page (<>,;"'()), and at most 254.
export function isValidEmail(email: unknown): email is string {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  return trimmed.length <= 254 && /^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[^\s@<>,;"()]+$/.test(trimmed);
}

// otp_codes.purpose (migrations 20261001100000, 20261213200800): sign-up, reset and log-in codes
// never count for each other.
export type CodePurpose = "signup" | "reset" | "login";

// Same rule as the app's src/lib/password.ts: not 'low' = 8+ characters and at least two of
// upper case, digit, symbol.
const SPECIAL = /[!@#$%^&*()\-_=+[\]{};:'",.<>/?\\|`~]/;
export function isStrongPassword(pw: unknown): pw is string {
  if (typeof pw !== "string" || pw.length < 8) return false;
  return [/[A-Z]/.test(pw), /[0-9]/.test(pw), SPECIAL.test(pw)].filter(Boolean).length >= 2;
}

// The signed-in caller's access token, or null.
export function bearerToken(req: Request): string | null {
  const m = /^bearer\s+(\S+)\s*$/i.exec(req.headers.get("authorization") ?? "");
  return m ? m[1] : null;
}

export function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

export function generateCode(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return (n[0] % 1_000_000).toString().padStart(6, "0");
}

export async function sha256(input: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What one verify attempt writes. The try always counts; the code is spent on a match or on
// the last wrong try; verified_at is stamped on a match ONLY, so burning all five tries never
// earns a sign-up.
export function attemptPatch(input: { hashMatches: boolean; attempts: number; now: Date }) {
  const attempts = input.attempts + 1;
  const used = input.hashMatches || attempts >= MAX_ATTEMPTS;
  return input.hashMatches ? { attempts, used, verified_at: input.now.toISOString() } : { attempts, used };
}

// Cloudflare sets cf-connecting-ip and overwrites any client value. x-forwarded-for is only a
// fallback, and only its LAST entry (the one the proxy appended) — the first is client-controlled.
export function getClientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return hops.at(-1) ?? "unknown";
}

// Which code a try is for. `requestId`: the random id send-otp handed back with the code
// (otp_codes.request_id, 20261213200900_code_requests); a stranger never learns it, so they can't
// guess at or use up someone else's code. `network`: only old app builds' sign-up, which sends no
// id: then the latest code asked from the same network (otp_codes.network_hash), so a try from
// another network never touches the person's code either.
export type CodeRequest = { requestId: string } | { network: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isRequestId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

// The hash kept with a code for the network that asked for it; the database makes the same one
// (code_network_hash).
export function networkHash(ip: string): Promise<string> {
  return sha256(ip);
}

// The request a try names: its id when sent (anything else that isn't an id is null: refuse), or,
// with none sent, the caller's network.
export async function codeRequestFrom(requestId: unknown, ip: string): Promise<CodeRequest | null> {
  if (requestId === undefined || requestId === null) return { network: await networkHash(ip) };
  return isRequestId(requestId) ? { requestId: requestId.toLowerCase() } : null;
}

// Every limit below is counted and recorded in ONE database call, one caller at a time
// (migration 20261213200000_code_send_limits), so a burst of parallel requests can't all slip
// under it (lesson S-026). Any error, or an answer that isn't a plain yes, refuses.

// A per-address (or per-account) limit backed by public.auth_rate_limits (take_rate_slot).
// A null limit is not checked. Nothing is recorded when it refuses.
export async function takeRateSlot(
  db: SupabaseClient,
  key: string,
  action: string,
  limits: { perMinute?: number; perHour?: number; perDay?: number },
): Promise<boolean> {
  const { data, error } = await db.rpc("take_rate_slot", {
    p_key: key,
    p_action: action,
    p_per_minute: limits.perMinute ?? null,
    p_per_hour: limits.perHour ?? null,
    p_per_day: limits.perDay ?? null,
  });
  if (error) console.error("[rate-limit] failed (refusing):", error);
  return !error && data === true;
}

// Per network address: so many a minute and an hour for one action.
export function withinIpLimit(
  db: SupabaseClient,
  ip: string,
  action: string,
  perMinute: number,
  perHour: number,
): Promise<boolean> {
  return takeRateSlot(db, ip, action, { perMinute, perHour });
}

// One try at a code, counted before the code is checked (take_code_try): 10 a day per email from
// one network address; other networks never count. False = out of tries (answer TOO_MANY_TRIES)
// or the count failed.
export async function takeCodeTry(db: SupabaseClient, email: string, purpose: CodePurpose, ip: string) {
  const { data, error } = await db.rpc("take_code_try", { p_email: email, p_purpose: purpose, p_key: ip });
  if (error) console.error("[otp] try count failed (refusing):", error);
  return !error && data === true;
}

// What each refusal from issue_code says to the person.
const SEND_REFUSALS: Record<string, string> = {
  network: "Too many requests. Please try again later.",
  tries: TOO_MANY_TRIES,
  minute: "Please wait a minute before asking for another code.",
  hour: "Too many codes requested. Please try again later.",
  busy: "We can't send codes right now. Please try again in a few minutes.",
};

// Makes a code and stores its hash only if every limit allows (issue_code, one database call;
// 20261213200900_code_requests). Every refusal counts only this network: per address 5 a minute and
// 30 an hour, the tries left (takeCodeTry's), per email 1 a minute and 5 an hour for this kind of
// code; and sign-up and reset codes stop at 500 an hour overall ("busy"). Older open codes of this
// kind asked from the same network are retired. The row exists before the email is sent.
// The row id, its request id (for the app), the code to email, and `alert` when staff should hear
// of it ("email": 20 codes for one email in an hour; "busy": past 500 log-in codes an hour); or a
// 429 refusal.
export async function issueCode(
  db: SupabaseClient,
  email: string,
  purpose: CodePurpose,
  ip: string,
  action: string,
): Promise<
  | { id: string; requestId: string; code: string; alert?: string }
  | { status: 429; refused: string; error: string }
> {
  const code = generateCode();
  const { data, error } = await db.rpc("issue_code", {
    p_email: email,
    p_purpose: purpose,
    p_code_hash: await sha256(code),
    p_key: ip,
    p_action: action,
  });
  const answer = (data ?? {}) as { id?: unknown; request_id?: unknown; refused?: unknown; alert?: unknown };
  if (!error && typeof answer.id === "string" && answer.id && isRequestId(answer.request_id)) {
    return {
      id: answer.id,
      requestId: answer.request_id,
      code,
      ...(typeof answer.alert === "string" ? { alert: answer.alert } : {}),
    };
  }
  if (!error && typeof answer.refused === "string" && answer.refused in SEND_REFUSALS) {
    return { status: 429, refused: answer.refused, error: SEND_REFUSALS[answer.refused] };
  }
  console.error("[otp] issue_code failed (refusing):", error ?? "no answer");
  return { status: 429, refused: "error", error: SEND_REFUSALS.network };
}

// Narrows a code lookup to the request's own code (see CodeRequest).
function forRequest<Q>(q: Q, by: CodeRequest): Q {
  const query = q as unknown as { eq(column: string, value: unknown): Q };
  return "requestId" in by ? query.eq("request_id", by.requestId) : query.eq("network_hash", by.network);
}

// One try at the request's open code of this kind (see CodeRequest): looks it up and writes the
// attempt in one conditional UPDATE, so two parallel tries cannot both count as the same one.
// True on a match.
export async function tryCode(
  db: SupabaseClient,
  email: string,
  code: string,
  purpose: CodePurpose,
  by: CodeRequest,
) {
  const { data: rows, error: lookupError } = await forRequest(
    db.from("otp_codes")
      .select("id, code_hash, attempts")
      .eq("email", email)
      .eq("purpose", purpose),
    by,
  )
    .eq("used", false)
    .gt("expires_at", new Date().toISOString())
    .lt("attempts", MAX_ATTEMPTS)
    .order("expires_at", { ascending: false })
    .limit(1);
  const row = rows?.[0];
  if (lookupError || !row) {
    if (lookupError) console.error("[otp] lookup failed:", lookupError);
    return false;
  }
  return await countTry(db, row, code, true, (hashMatches) =>
    attemptPatch({ hashMatches, attempts: row.attempts, now: new Date() }));
}

// complete-signup's check of a sign-up code verify-otp already accepted (in the last 30 minutes).
// Every try counts against the same five as verify-otp: the code stays usable while attempts is
// at most MAX_ATTEMPTS, so guessing it here gets at most five tries in all. True on a match.
export async function tryVerifiedCode(db: SupabaseClient, email: string, code: string, by: CodeRequest) {
  const { data: rows, error: lookupError } = await forRequest(
    db.from("otp_codes")
      .select("id, code_hash, attempts")
      .eq("email", email)
      .eq("purpose", "signup"),
    by,
  )
    .gt("verified_at", new Date(Date.now() - VERIFIED_WINDOW_MS).toISOString())
    .lte("attempts", MAX_ATTEMPTS)
    .order("verified_at", { ascending: false })
    .limit(1);
  const row = rows?.[0];
  if (lookupError || !row) {
    if (lookupError) console.error("[otp] lookup failed:", lookupError);
    return false;
  }
  // The right code also stamps the row as claimed: hook_require_verified_signup lets an email
  // account be created only within minutes of this stamp (20261008130000_security_followups).
  return await countTry(db, row, code, false, (hashMatches) => ({
    attempts: row.attempts + 1,
    ...(hashMatches ? { signup_claimed_at: new Date().toISOString() } : {}),
  }));
}

// Writes one try on a code row, only if nobody else counted a try on it since it was read (and,
// for an open code, it wasn't retired meanwhile). True when the code matched AND this write won,
// so a burst of parallel guesses gets one counted try, not many.
async function countTry(
  db: SupabaseClient,
  row: { id: string; code_hash: string; attempts: number },
  code: string,
  mustBeOpen: boolean,
  patch: (hashMatches: boolean) => Record<string, unknown>,
) {
  const hashMatches = (await sha256(code)) === row.code_hash;
  let update = db.from("otp_codes").update(patch(hashMatches)).eq("id", row.id);
  if (mustBeOpen) update = update.eq("used", false);
  const { data: updated, error: updateError } = await update.eq("attempts", row.attempts).select("id");
  if (updateError) console.error("[otp] update failed:", updateError);
  return hashMatches && !updateError && !!updated?.length;
}

// What complete-signup asks the admin API for: a confirmed email user carrying SIGNUP_VIA.
// `password`: only old app builds send one; without it the account has no password at all and is
// entered by emailed code only (owner, 2026-12-13). `termsAcceptedAt`: when the person continued
// past "By continuing you agree to the Terms and Privacy Policy" (the app sends terms_accepted:
// true). Kept in app_metadata, which only the server can write, so no table change is needed.
export function signupUserAttributes(email: string, password: string | undefined, termsAcceptedAt?: Date) {
  const app_metadata: { signup_via: string; terms_accepted_at?: string } = { signup_via: SIGNUP_VIA };
  if (termsAcceptedAt) app_metadata.terms_accepted_at = termsAcceptedAt.toISOString();
  return password === undefined
    ? { email, email_confirm: true, app_metadata }
    : { email, password, email_confirm: true, app_metadata };
}

export const MIN_SIGNUP_AGE = 13;
export const MAX_SIGNUP_AGE = 120;
export const UNDER_AGE = "You need to be 13 or older to use Mahi.";
export const INVALID_DATE_OF_BIRTH = "Enter a valid date of birth.";
export const DATE_OF_BIRTH_REQUIRED = "Enter your date of birth.";
export const AGE_REQUIRED = "Enter your age.";
export const INVALID_AGE = "Enter a valid age.";

// complete-signup without a password: the age in whole years the app sends. None is refused
// ("age_required"), so a direct call can't skip the check; a whole number from 0 to 12 is
// "under_13"; anything else that isn't a whole number from 13 to 120 (a fraction, text, a negative
// number, over 120) is "invalid_age". The age is only checked here, never kept.
export function signupYearsProblem(
  age: unknown,
): null | { code: "age_required" | "under_13" | "invalid_age"; error: string } {
  if (age === undefined || age === null) return { code: "age_required", error: AGE_REQUIRED };
  if (typeof age !== "number" || !Number.isInteger(age) || age < 0 || age > MAX_SIGNUP_AGE) {
    return { code: "invalid_age", error: INVALID_AGE };
  }
  if (age < MIN_SIGNUP_AGE) return { code: "under_13", error: UNDER_AGE };
  return null;
}

// complete-signup: Mahi is for people 13 and over (store review, build 1.0.0). `dob` is the
// date of birth the app sends, "YYYY-MM-DD". A date that isn't real, is after today or more than
// 120 years ago is refused; so is anyone whose 13th birthday (UTC) is after today. No date at all
// is refused too ("date_of_birth_required"), so a direct call can't skip the check. (Test builds
// 10 to 14 didn't send one; they never reach the store and are cut off at launch.)
// The date itself is not kept here: the app writes it with the profile and the database moves it
// into profile_private (20261006130000_private_details).
export function signupAgeProblem(
  dob: unknown,
  now: Date,
): null | { code: "date_of_birth_required" | "under_13" | "invalid_date_of_birth"; error: string } {
  if (dob === undefined || dob === null) {
    return { code: "date_of_birth_required", error: DATE_OF_BIRTH_REQUIRED };
  }
  const invalid = { code: "invalid_date_of_birth" as const, error: INVALID_DATE_OF_BIRTH };
  const m = typeof dob === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob) : null;
  if (!m) return invalid;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== mo - 1 || born.getUTCDate() !== d) {
    return invalid;
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (born.getTime() > today || y < now.getUTCFullYear() - 120) return invalid;
  if (Date.UTC(y + MIN_SIGNUP_AGE, mo - 1, d) > today) return { code: "under_13", error: UNDER_AGE };
  return null;
}

// reset-password: signs the account out everywhere (revoke_user_sessions, migration
// 20261008100000_security_hardening), sets the new password, then signs out again so a session
// made in between doesn't survive either. Fails closed: if the first sign-out fails the password
// is left alone; if the one after the change fails, the caller is told (passwordChanged: true)
// and must not answer success. The change can't be rolled back (the old password is never known
// here), so the reply has to say plainly that other devices may still be signed in. `signedOut`:
// the first sign-out went through, so every phone is already logged out (and its push token gone)
// even when the password then failed to change — the reply must say that too (resetFailureReply).
export async function setPasswordAndSignOut(db: SupabaseClient, userId: string, password: string) {
  const signOut = () => db.rpc("revoke_user_sessions", { p_user: userId });
  const { error: before } = await signOut();
  if (before) {
    console.error("[otp] sign-out before password change failed:", before);
    return { error: before, passwordChanged: false, signedOut: false };
  }
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  if (error) return { error, passwordChanged: false, signedOut: true };
  const { error: after } = await signOut();
  if (after) {
    console.error("[otp] sign-out after password change failed:", after);
    return { error: after, passwordChanged: true, signedOut: true };
  }
  return { error: null, passwordChanged: true, signedOut: true };
}

// What reset-password answers when setPasswordAndSignOut didn't fully work. Never ok, and each
// answer says exactly what happened, so the person knows what state their account is in.
export function resetFailureReply(result: { passwordChanged: boolean; signedOut: boolean }): {
  status: number;
  body: { error: string; passwordChanged?: true; signedOut?: true };
} {
  if (result.passwordChanged) {
    return {
      status: 500,
      body: {
        error: "Your password was changed, but we couldn't sign out your other devices. " +
          "Ask for a new code and reset it again.",
        passwordChanged: true,
      },
    };
  }
  if (result.signedOut) {
    return {
      status: 500,
      body: {
        error: "Your password was not changed, but every phone logged in to your account was logged out. " +
          "Ask for a new code and try again.",
        signedOut: true,
      },
    };
  }
  return { status: 500, body: { error: "Couldn't change your password. Ask for a new code and try again." } };
}
