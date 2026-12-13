// send-reset-code — emails a 6-digit code for choosing a new password (flag auth-password-reset).
//
// Body: { email }. Never reveals whether the email has an account: every valid email gets the
// same answer AND the same work (a code is stored and emailed either way, so even the response
// time is the same); the email's words make sense with or without an account. reset-password
// only changes a password for an account that exists.
// Limits as send-otp (issue_code, one database call): reset codes are counted apart from sign-up
// codes, and the same with or without an account, so the limit doesn't tell either. Stores only
// the code's hash (purpose 'reset').
// Secrets: RESEND_API_KEY, plus the built-in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
import { codeEmailHtml, sendEmail } from "../_shared/email.ts";
import { admin, getClientIp, isValidEmail, issueCode, json, normalizeEmail } from "../_shared/otp.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { email: rawEmail } = body;
    if (!isValidEmail(rawEmail)) return json({ error: "Enter a valid email." }, 400);
    const email = normalizeEmail(rawEmail);
    const db = admin();

    // Every limit, and the stored code, in one database call before anything is sent.
    const stored = await issueCode(db, email, "reset", getClientIp(req), "send-reset-code");
    if (!("code" in stored)) {
      if (stored.refused === "busy") reportProblem("send-reset-code", new Error("the hourly cap on code emails was reached"));
      return json({ error: stored.error }, stored.status);
    }

    const sent = await sendEmail(
      email,
      `${stored.code} — Reset your Mahi password`,
      codeEmailHtml(stored.code, {
        title: "Reset your Mahi password",
        heading: "Choose a new password",
        intro: "Someone asked to reset the password of the Mahi account on this email. " +
          "To choose a new password, enter this code in the app.",
        ignoreNote: "You can safely ignore this email. Your password only changes with this code.",
      }),
    );
    if (!sent) {
      await db.from("otp_codes").delete().eq("id", stored.id);
      return json({ error: "Failed to send email. Please try again." }, 500);
    }

    return json({ sent: true, request_id: stored.requestId });
  } catch (err) {
    console.error("[send-reset-code] error:", err);
    reportProblem("send-reset-code", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
