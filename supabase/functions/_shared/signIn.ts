// Getting in by emailed code, with no password (owner, 2026-12-13: "no password"): the flows of
// send-otp, complete-signup and login-with-code. Each function's index.ts only reads the request
// and hands it here, so every rule below is tested in signIn_test.ts.
//
// The one-time sign-in token. complete-signup (without a password) and login-with-code answer
// { token_hash }, made by the admin magic-link call (auth.admin.generateLink, type 'magiclink'),
// which never sends an email. The app trades it for a session at once with
//   supabase.auth.verifyOtp({ token_hash, type: 'email' })
// ('email' is the current name for it; 'magiclink' is the deprecated name of the same check). It
// works once and runs out with the project's email code expiry. It only ever comes in a function's
// answer, so an app link that carries a token or token hash must never be accepted (lesson S-043).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { type CodeEmailWords, codeEmailHtml, sendEmail } from "./email.ts";
import {
  codeRequestFrom,
  INVALID_CODE,
  isRequestId,
  isStrongPassword,
  isValidEmail,
  issueCode,
  normalizeEmail,
  signupAgeProblem,
  signupUserAttributes,
  signupYearsProblem,
  takeCodeTry,
  TOO_MANY_TRIES,
  tryCode,
  tryVerifiedCode,
  withinIpLimit,
} from "./otp.ts";

export type Reply = { status: number; body: Record<string, unknown> };
const reply = (status: number, body: Record<string, unknown>): Reply => ({ status, body });

// What the app passes to verifyOtp with the token (see the top of this file).
export const TOKEN_TYPE = "email";
// login-with-code's one answer for every failure that could tell whether an account exists.
export const LOG_IN_FAILED = INVALID_CODE;
const SOMETHING_WRONG = "Something went wrong. Please try again.";
const TOO_MANY_REQUESTS = "Too many requests. Please try again later.";
const WEAK_PASSWORD = "Use 8 or more characters with two of: a capital letter, a number, a symbol.";
// The per-network-address limit on asking for log-in codes is kept apart from sign-up's.
export const LOGIN_SEND_ACTION = "send-otp-login";

const isSixDigits = (code: unknown): code is string => typeof code === "string" && /^\d{6}$/.test(code);

// ── The one-time sign-in token ────────────────────────────────────────────────────────────────

// A token for the account `userId`, or null (logged without the email or token). Null too when the
// call answers for a different account: generateLink makes a new account for an email that has
// none, so a token for anyone else is never used.
export async function signInToken(db: SupabaseClient, userId: string, email: string): Promise<string | null> {
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (error) {
    console.error("[sign-in] token not made:", error.status, error.code);
    return null;
  }
  if (data?.user?.id !== userId) {
    console.error("[sign-in] token named another account; not used");
    return null;
  }
  const token = data?.properties?.hashed_token;
  return typeof token === "string" && token ? token : null;
}

// True while an account's ban (Auth's banned_until) lasts. A value that can't be read counts as
// banned, so a fault never lets a banned account in.
function isBanned(user: { banned_until?: string | null }, now: Date): boolean {
  if (!user.banned_until) return false;
  const until = Date.parse(user.banned_until);
  return Number.isNaN(until) || until > now.getTime();
}

// ── send-otp ──────────────────────────────────────────────────────────────────────────────────

export type SendPurpose = "signup" | "login";

// The code emails. Every word is plain text, safe in the page and the subject.
export const CODE_EMAILS: Record<SendPurpose, CodeEmailWords> = {
  signup: {
    title: "Confirm your Mahi account",
    heading: "Welcome &mdash; you&rsquo;re almost in.",
    intro: "Thank you for joining Mahi. To finish setting up your account, enter this code in the app.",
    ignoreNote: "You can safely ignore this email. No account is created without this code.",
  },
  login: {
    title: "Your Mahi log-in code",
    heading: "Welcome back.",
    intro: "To log in to Mahi, enter this code in the app.",
    ignoreNote: "You can safely ignore this email. Nobody can log in to your account without this code.",
  },
};

export function sendCodeEmail(email: string, purpose: SendPurpose, code: string): Promise<boolean> {
  const words = CODE_EMAILS[purpose];
  return sendEmail(email, `${code} — ${words.title}`, codeEmailHtml(code, words));
}

// Lets background work (a log-in code email) finish after the answer has gone. A failure is only
// logged: whoever starts the work handles its own result.
export function inBackground(task: Promise<unknown>): void {
  const settled = task.catch((err) => console.error("[sign-in] background work failed:", (err as Error)?.name));
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(settled);
}

export interface SendDeps {
  send: (email: string, purpose: SendPurpose, code: string) => Promise<boolean>;
  background: (task: Promise<unknown>) => void;
  report: (err: unknown) => void;
}

// send-otp. `purpose` missing (old builds) means 'signup', which works exactly as before: the
// email is sent before the answer, and a failed send is a 500.
// Every answer that sends (or, for log-in, may send) a code carries `request_id`, the random id
// stored with that code (20261213200900_code_requests): checking the code needs it, so nobody else
// can guess at or use up this code. An `alert` from the limits (many codes for one email from
// several networks, or past 500 log-in codes an hour) is reported to staff; nothing is refused for it.
// 'login': the code is stored through the same limits for EVERY valid email, account or not, so
// the limits answer alike; then the account is looked up, and only when there is one is the code
// emailed, in the background. So the answer is { sent: true } either way and never waits for the
// email, and the time it takes is the same (lesson S-022). A log-in email that fails is forgotten
// (the person can ask again at once) and reported, without the email.
export async function sendCode(
  db: SupabaseClient,
  body: Record<string, unknown>,
  ip: string,
  deps: SendDeps,
): Promise<Reply> {
  const purpose = body.purpose === undefined || body.purpose === null ? "signup" : body.purpose;
  if (purpose !== "signup" && purpose !== "login") return reply(400, { error: "Unknown kind of code" });
  if (!isValidEmail(body.email)) return reply(400, { error: "Valid email required" });
  const email = normalizeEmail(body.email);

  // Every limit, and the stored code, in one database call before anything is sent.
  const stored = await issueCode(db, email, purpose, ip, purpose === "login" ? LOGIN_SEND_ACTION : "send-otp");
  if (!("code" in stored)) {
    if (stored.refused === "busy") deps.report(new Error("the hourly cap on code emails was reached"));
    return reply(stored.status, { error: stored.error });
  }
  if (stored.alert) deps.report(new Error(`code limits alert: ${stored.alert}`));
  const sent = reply(200, { sent: true, request_id: stored.requestId });
  // Don't let a failed send use up the person's allowance for a minute.
  const forget = async () => {
    await db.from("otp_codes").delete().eq("id", stored.id);
  };

  if (purpose === "signup") {
    if (!(await deps.send(email, "signup", stored.code))) {
      await forget();
      return reply(500, { error: "Failed to send email. Please try again." });
    }
    return sent;
  }

  const { data: userId, error } = await db.rpc("auth_user_id_by_email", { p_email: email });
  if (error) {
    await forget();
    deps.report(new Error("account lookup for a log-in code failed"));
    return reply(500, { error: SOMETHING_WRONG });
  }
  if (typeof userId === "string" && userId) {
    deps.background((async () => {
      let sent = false;
      try {
        sent = await deps.send(email, "login", stored.code);
      } catch (err) {
        console.error("[send-otp] log-in code email failed:", (err as Error)?.name);
      }
      if (!sent) {
        await forget();
        deps.report(new Error("a log-in code email was not sent"));
      }
    })());
  }
  return sent;
}

// ── complete-signup ───────────────────────────────────────────────────────────────────────────

// The profile complete-signup makes with the account (no-password path), so an account never
// exists without one. Display name, phone number and goals come later, on the setup screens.
export type NewProfile = { username: string; first_name: string | null; last_name: string | null };

export type SignupRequest =
  | { kind: "password"; email: string; code: string; password: string; termsAccepted: boolean }
  | { kind: "code"; email: string; code: string; termsAccepted: boolean; profile?: NewProfile };

// The database's username rule (clean_profile_names, 20261015130000_small_fixes): 3 to 30 lower-case
// letters, numbers, dots or underscores, after trimming and lower-casing. Kept names and taken ones
// are asked of username_available.
const USERNAME = /^[a-z0-9._]{3,30}$/;
const INVALID_USERNAME = "A username is 3 to 30 letters, numbers, dots or underscores.";
const USERNAME_TAKEN = "That username is taken. Try another.";
const BAD_NAME = "Enter your name (50 characters at most).";

// A profile from the request: null for none sent (screens from before make it themselves), or a
// 400 reply when it breaks the rules.
function readProfile(raw: unknown): NewProfile | null | Reply {
  if (raw === undefined || raw === null) return null;
  const p = (typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const username = typeof p.username === "string" ? p.username.trim().toLowerCase() : "";
  if (!USERNAME.test(username)) return reply(400, { error: INVALID_USERNAME, code: "invalid_username" });
  const name = (v: unknown): string | null | undefined => {
    if (v === undefined || v === null) return null;
    if (typeof v !== "string" || v.trim().length > 50) return undefined;
    return v.trim() || null;
  };
  const first_name = name(p.first_name);
  const last_name = name(p.last_name);
  if (first_name === undefined || last_name === undefined) return reply(400, { error: BAD_NAME, code: "invalid_name" });
  return { username, first_name, last_name };
}

// The two shapes complete-signup takes. With a password (old builds:
// { email, password, code, date_of_birth }), checked exactly as before: the password rule, the
// code's shape, then the date of birth. Without one (this build: { email, code, age }): the age,
// then the code's shape. Every check here comes before a code is tried.
export function readSignupRequest(body: Record<string, unknown>, now: Date): SignupRequest | Reply {
  const { email: rawEmail, password, code, date_of_birth, age, terms_accepted } = body;
  if (!isValidEmail(rawEmail)) return reply(400, { error: "Valid email required" });
  const termsAccepted = terms_accepted === true;
  if (password !== undefined) {
    if (!isStrongPassword(password)) return reply(400, { error: WEAK_PASSWORD });
    if (!isSixDigits(code)) return reply(400, { error: INVALID_CODE });
    const ageProblem = signupAgeProblem(date_of_birth, now);
    if (ageProblem) return reply(400, ageProblem);
    return { kind: "password", email: normalizeEmail(rawEmail), code, password, termsAccepted };
  }
  const ageProblem = signupYearsProblem(age);
  if (ageProblem) return reply(400, ageProblem);
  if (!isSixDigits(code)) return reply(400, { error: INVALID_CODE });
  const profile = readProfile(body.profile);
  if (profile && "status" in profile) return profile;
  return {
    kind: "code",
    email: normalizeEmail(rawEmail),
    code,
    termsAccepted,
    ...(profile ? { profile } : {}),
  };
}

// complete-signup: the code verify-otp accepted (the same tries and limits as before), then the
// account, created confirmed. Old builds get the old answer { ok, user }; without a password the
// answer is { token_hash } (see the top of this file). If the account was made but no token could
// be, the answer is a 500 with code "log_in_needed": the account is there, and the person logs in
// with a log-in code.
export async function completeSignup(
  db: SupabaseClient,
  body: Record<string, unknown>,
  ip: string,
  now: Date,
  report: (err: unknown) => void,
): Promise<Reply> {
  const request = readSignupRequest(body, now);
  if ("status" in request) return request;
  const { email, code } = request;
  // The code of the app's own request (old builds send none: their network's latest code).
  const by = await codeRequestFrom(body.request_id, ip);
  if (!by) return reply(400, { error: INVALID_CODE });

  if (!(await withinIpLimit(db, ip, "complete-signup", 5, 10))) return reply(429, { error: TOO_MANY_REQUESTS });
  if (!(await takeCodeTry(db, email, "signup", ip))) return reply(429, { error: TOO_MANY_TRIES });
  const profile = request.kind === "code" ? request.profile : undefined;
  // Checked before the code is tried, so picking another username uses no try.
  if (profile) {
    const { data: available, error: availableError } = await db.rpc("username_available", {
      p_username: profile.username,
    });
    if (availableError) {
      console.error("[complete-signup] username check failed:", availableError.code);
      return reply(500, { error: SOMETHING_WRONG });
    }
    if (available !== true) return reply(409, { error: USERNAME_TAKEN, code: "username_taken" });
  }
  if (!(await tryVerifiedCode(db, email, code, by))) {
    return reply(400, { error: "Your code has expired. Go back and ask for a new one." });
  }

  const password = request.kind === "password" ? request.password : undefined;
  const { data, error } = await db.auth.admin.createUser(
    signupUserAttributes(email, password, request.termsAccepted ? now : undefined),
  );
  if (error || !data.user) {
    if (error?.code === "email_exists") {
      return reply(409, { error: "This email already has an account. Log in instead.", code: "email_exists" });
    }
    console.error("[complete-signup] createUser failed:", error?.status, error?.code);
    return reply(500, { error: "Failed to create account. Please try again." });
  }
  if (request.kind === "password") return reply(200, { ok: true, user: { id: data.user.id, email: data.user.email } });

  if (profile) {
    const made = await insertProfile(db, data.user.id, profile, report);
    if (made) return made;
  }

  const tokenHash = await signInToken(db, data.user.id, email);
  if (!tokenHash) {
    report(new Error("an account was made but no sign-in token could be"));
    return reply(500, {
      error: "Your account is ready, but we couldn't log you in. Log in with your email.",
      code: "log_in_needed",
    });
  }
  return reply(200, { token_hash: tokenHash });
}

// The new account's profile row, written with the server's rights. If it can't be, the account just
// made is deleted, so an account never exists without a profile: null on success, else the reply.
async function insertProfile(
  db: SupabaseClient,
  userId: string,
  profile: NewProfile,
  report: (err: unknown) => void,
): Promise<Reply | null> {
  const { error } = await db.from("profiles").insert({ id: userId, ...profile });
  if (!error) return null;
  console.error("[complete-signup] profile insert failed:", error.code);
  const { error: deleteError } = await db.auth.admin.deleteUser(userId);
  if (deleteError) {
    console.error(`[complete-signup] STAFF: account ${userId} has no profile and could not be removed`);
    report(new Error("an account was made but neither its profile nor its removal worked"));
  }
  // 23505: someone took the username a moment ago; 22023: the database's username rules.
  if (error.code === "23505" || error.code === "22023") {
    return reply(409, { error: USERNAME_TAKEN, code: "username_taken" });
  }
  return reply(500, { error: "Failed to create account. Please try again." });
}

// ── login-with-code ───────────────────────────────────────────────────────────────────────────

// login-with-code: one try at the open LOG-IN code of the request send-otp answered (`request_id`,
// always needed; a sign-up code never counts), with the same limits as checking a sign-up code:
// 5 a minute and 10 an hour per network address, 10 tries a day per email from one address (other
// networks never count), five tries a code. On a
// match, the account is looked up; none, or a ban that hasn't ended (banned_until, or profiles.is_banned, which is how staff ban), gets the same answer as a
// wrong code, and so does input that can't be a code. Limits refuse alike, account or not (429).
// A 500 comes only from a server fault, reported without the email.
export async function logInWithCode(
  db: SupabaseClient,
  body: Record<string, unknown>,
  ip: string,
  now: Date,
  report: (err: unknown) => void,
): Promise<Reply> {
  const failed = reply(400, { error: LOG_IN_FAILED });
  const { email: rawEmail, code, request_id: requestId } = body;
  if (!isValidEmail(rawEmail) || !isSixDigits(code) || !isRequestId(requestId)) return failed;
  const email = normalizeEmail(rawEmail);

  if (!(await withinIpLimit(db, ip, "login-with-code", 5, 10))) return reply(429, { error: TOO_MANY_REQUESTS });
  if (!(await takeCodeTry(db, email, "login", ip))) return reply(429, { error: TOO_MANY_TRIES });
  if (!(await tryCode(db, email, code, "login", { requestId: requestId.toLowerCase() }))) return failed;

  const { data: userId, error } = await db.rpc("auth_user_id_by_email", { p_email: email });
  if (error) {
    report(new Error("account lookup for a log-in failed"));
    return reply(500, { error: SOMETHING_WRONG });
  }
  if (typeof userId !== "string" || !userId) return failed;

  const { data: found, error: userError } = await db.auth.admin.getUserById(userId);
  if (userError || !found?.user) {
    report(new Error("account read for a log-in failed"));
    return reply(500, { error: SOMETHING_WRONG });
  }
  if (isBanned(found.user, now)) return failed;
  // Staff bans and suspensions set profiles.is_banned (Auth's banned_until is never set by them).
  // Unreadable refuses; no profile yet (an account still on its setup screens) is no ban.
  const { data: profile, error: profileError } = await db.from("profiles").select("is_banned").eq("id", userId)
    .maybeSingle();
  if (profileError) {
    report(new Error("ban check for a log-in failed"));
    return reply(500, { error: SOMETHING_WRONG });
  }
  if ((profile as { is_banned?: unknown } | null)?.is_banned !== false && profile !== null) return failed;

  const tokenHash = await signInToken(db, userId, email);
  if (!tokenHash) {
    report(new Error("no sign-in token could be made for a log-in"));
    return reply(500, { error: SOMETHING_WRONG });
  }
  return reply(200, { token_hash: tokenHash });
}
