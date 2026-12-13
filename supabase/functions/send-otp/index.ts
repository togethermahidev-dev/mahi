// send-otp — makes a 6-digit sign-up code, stores only its hash, emails the code via Resend.
//
// Body: { email }. A `code` sent by old app builds is ignored; the server always makes the code.
// Limits (issue_code, one database call, one caller at a time: 20261213200000_code_send_limits):
// 5 per network address per minute and 30 per hour; none once this address has made 15 tries on
// the email today, or every network 100; 1 code per email per minute and 5 per hour; 500 code
// emails an hour overall. A new code retires the older ones, so verify-otp only ever sees the latest.
// Only sign-up codes (purpose 'signup') count here; reset codes are send-reset-code's.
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
    if (!isValidEmail(rawEmail)) return json({ error: "Valid email required" }, 400);
    const email = normalizeEmail(rawEmail);
    const db = admin();

    // Every limit, and the stored code, in one database call before anything is sent.
    const stored = await issueCode(db, email, "signup", getClientIp(req), "send-otp");
    if (!("code" in stored)) {
      if (stored.refused === "busy") reportProblem("send-otp", new Error("the hourly cap on code emails was reached"));
      return json({ error: stored.error }, stored.status);
    }

    const sent = await sendEmail(
      email,
      `${stored.code} — Confirm your Mahi account`,
      codeEmailHtml(stored.code, {
        title: "Confirm your Mahi account",
        heading: "Welcome &mdash; you&rsquo;re almost in.",
        intro: "Thank you for joining Mahi. To finish setting up your account, enter this code in the app.",
        ignoreNote: "You can safely ignore this email. No account is created without this code.",
      }),
    );
    if (!sent) {
      // Don't let a failed send use up the user's per-minute allowance.
      await db.from("otp_codes").delete().eq("id", stored.id);
      return json({ error: "Failed to send email. Please try again." }, 500);
    }

    return json({ sent: true });
  } catch (err) {
    console.error("[send-otp] error:", err);
    reportProblem("send-otp", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
