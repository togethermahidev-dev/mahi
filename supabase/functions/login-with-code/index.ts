// login-with-code — logs in to an existing account with the emailed log-in code (there are no
// passwords any more, owner 2026-12-13).
//
// Body: { email, code, request_id }. The code and request_id come from send-otp with purpose
// 'login'; the code is tried only with its own request (20261213200900_code_requests).
// One try at the latest open LOG-IN code for the email (a sign-up or reset code never counts), with
// the same limits as checking a sign-up code: five tries a code (one atomic update per try),
// 15 tries a day per email from one network address and 100 from all (takeCodeTry, purpose
// 'login'), and 5 per network address per minute and 10 per hour (action 'login-with-code').
// On a match: the account for the email, unless it is banned (banned_until still ahead, or
// profiles.is_banned, which staff bans set).
// Answer: { token_hash }, a one-time sign-in token from the admin magic-link call
// (auth.admin.generateLink type 'magiclink'), which never sends an email. The app trades it for the
// session at once with:
//   supabase.auth.verifyOtp({ token_hash, type: 'email' })
// Every failure that could tell whether an account exists gets the one answer
// 400 { error: "Invalid or expired code" }: a wrong, used or expired code, no account, a banned
// account, and input that can't be an email and a code. The limits answer 429 alike, account or not.
// A 500 comes only from a server fault after a right code, reported without the email.
// Flows and tests: _shared/signIn.ts, _shared/signIn_test.ts.
// Deploy with --no-verify-jwt (the caller is signed out; the code is the check). Deploy after
// 20261213200800_log_in_codes.
// Secrets: the built-in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
import { admin, getClientIp, json } from "../_shared/otp.ts";
import { logInWithCode } from "../_shared/signIn.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { status, body: answer } = await logInWithCode(
      admin(),
      body,
      getClientIp(req),
      new Date(),
      (err) => reportProblem("login-with-code", err),
    );
    return json(answer, status);
  } catch (err) {
    console.error("[login-with-code] error:", err);
    reportProblem("login-with-code", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
