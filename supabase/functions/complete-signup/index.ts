// complete-signup — creates the account once the email's code has been verified. The only way an
// account is made.
//
// Body, this build (no password, owner 2026-12-13): { email, code, request_id, age, terms_accepted?,
// profile: { username, first_name, last_name } }. request_id is from send-otp (none from older
// builds: then the latest code asked from the same network). With a profile, the username is
// checked first (the database's format rule, then username_available for kept and taken names:
// 400 "invalid_username" / 409 "username_taken", before any code try); once the account is made its
// profiles row is written with full rights, and if that fails the new account is deleted again, so
// an account never exists without a profile. Display name, phone and goals come later.
// Body, old builds: { email, password, code, date_of_birth, terms_accepted? }, which works exactly
// as before. A body with a `password` is the old one.
// Checked before the code is tried, so a bad request never uses a try:
// - old builds: the password rule (as reset-password), then the date of birth: none, under 13, or a
//   date that isn't real or is in the future is refused ("date_of_birth_required" / "under_13" /
//   "invalid_date_of_birth"; signupAgeProblem);
// - this build: the age in whole years: none ("age_required"), 0 to 12 ("under_13"), or anything
//   that isn't a whole number from 13 to 120 ("invalid_age"); signupYearsProblem. Neither the date
//   nor the age is kept here (the old app saves the date with the profile, which moves it into
//   profile_private).
// Then the code: the account is created only if verify-otp stamped a sign-up code for this email in
// the last 30 minutes AND the code sent here is that same code, so knowing someone's email is not
// enough to take the account in that window. Tries here count against the code's same five tries
// as verify-otp (tryVerifiedCode). A log-in code never counts. The right code stamps the code row as
// claimed, and hook_require_verified_signup refuses an email sign-up without a stamp from the last
// 5 minutes, which keeps the public sign-up endpoint closed (20261008130000_security_followups).
// Limits: none once this network address is out of sign-up tries on the email for the day, or
// every network is (takeCodeTry); 5 per network address per minute and 10 per hour.
// The account is created already confirmed, carrying app_metadata.signup_via; terms_accepted: true
// stamps app_metadata.terms_accepted_at (the app shows "By continuing you agree to the Terms and
// Privacy Policy" at the first step). This build's account has no password at all.
// Answer, old builds: { ok: true, user: { id, email } }, as before.
// Answer, this build: { token_hash }, a one-time sign-in token from the admin magic-link call
// (auth.admin.generateLink type 'magiclink'), which never sends an email. The app trades it for the
// session at once with:
//   supabase.auth.verifyOtp({ token_hash, type: 'email' })
// If the account was made but no token could be: 500 { code: "log_in_needed" }; the person logs in
// with a log-in code (send-otp purpose 'login', then login-with-code).
// Other answers: 409 { code: "email_exists" } when the email already has an account (offer to log in); 429 for the limits; 400 "Your code has
// expired…" for a wrong or unchecked code.
// Flows and tests: _shared/signIn.ts, _shared/signIn_test.ts. Deploy with --no-verify-jwt.
import { admin, getClientIp, json } from "../_shared/otp.ts";
import { completeSignup } from "../_shared/signIn.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { status, body: answer } = await completeSignup(
      admin(),
      body,
      getClientIp(req),
      new Date(),
      (err) => reportProblem("complete-signup", err),
    );
    return json(answer, status);
  } catch (err) {
    console.error("[complete-signup] error:", err);
    reportProblem("complete-signup", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
