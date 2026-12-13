// send-otp — makes a 6-digit code, stores only its hash, emails the code via Resend. One function
// for both ways in (there are no passwords any more, owner 2026-12-13): sign-up and log-in.
//
// Body: { email, purpose?: 'signup' | 'login' }. No purpose (old builds) means 'signup'. A `code`
// sent by old app builds is ignored; the server always makes the code.
// 'signup': as before. The email is sent before the answer; a failed send is a 500 and the code is
//   forgotten. Answer { sent: true }.
// 'login': the code is stored through the same limits for every valid email, then emailed ("Your
//   Mahi log-in code") ONLY when an account has that email (auth_user_id_by_email), in the
//   background. The answer is { sent: true } either way and never waits for the email, so neither
//   the answer, the limits nor the time taken tell whether an account exists (lesson S-022).
//   login-with-code takes the code.
// Limits (issue_code, one database call, one caller at a time: 20261213200000_code_send_limits,
// 'login' since 20261213200800_log_in_codes): 5 per network address per minute and 30 per hour;
// none once this address has made 15 tries on the email today, or every network 100; 1 code per
// email per minute and 5 per hour; 500 code emails an hour overall, every kind together. A new
// code retires the older ones of its kind. Sign-up, log-in and reset codes are counted apart
// (purpose 'signup' / 'login'; the address limit for log-in codes is the action 'send-otp-login').
// Flows and tests: _shared/signIn.ts, _shared/signIn_test.ts.
// Deploy with --no-verify-jwt (anyone signed out calls it). Deploy after 20261213200800.
// Secrets: RESEND_API_KEY, plus the built-in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
import { admin, getClientIp, json } from "../_shared/otp.ts";
import { inBackground, sendCode, sendCodeEmail } from "../_shared/signIn.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { status, body: answer } = await sendCode(admin(), body, getClientIp(req), {
      send: sendCodeEmail,
      background: inBackground,
      report: (err) => reportProblem("send-otp", err),
    });
    return json(answer, status);
  } catch (err) {
    console.error("[send-otp] error:", err);
    reportProblem("send-otp", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
