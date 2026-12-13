// reset-password — sets a new password once the emailed reset code checks out
// (flag auth-password-reset).
//
// Body: { email, code, password }. The password must pass the same rule as sign-up before the
// code is tried, so a weak password does not use up a try. The code gets 5 tries (see tryCode)
// and is spent on a match. Only then is the account looked up (server-only SQL function
// auth_user_id_by_email) and its password set with the service-role admin API, and then every
// session of the account is signed out before and after (setPasswordAndSignOut →
// revoke_user_sessions), so whoever else was signed in loses access. If any step fails the reset
// never answers ok: a failed first sign-out changes nothing; a failed password change after it
// says the password was not changed but every phone was logged out; a failed sign-out after the
// change says the password changed but other devices may still be signed in. A wrong code, an expired one, and an email without an
// account all get the same answer.
// Limits: 15 tries a day per email from one network address and 100 from all (takeCodeTry;
// counted the same with or without an account); 5 per network address per minute and 10 per hour.
import {
  codeRequestFrom,
  admin,
  getClientIp,
  INVALID_CODE,
  isStrongPassword,
  isValidEmail,
  json,
  normalizeEmail,
  resetFailureReply,
  setPasswordAndSignOut,
  takeCodeTry,
  TOO_MANY_TRIES,
  tryCode,
  withinIpLimit,
} from "../_shared/otp.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { email: rawEmail, code, password } = body;
    if (!isValidEmail(rawEmail)) return json({ error: "Enter a valid email." }, 400);
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return json({ error: "Enter the 6-digit code." }, 400);
    if (!isStrongPassword(password)) {
      return json({ error: "Use 8 or more characters with two of: a capital letter, a number, a symbol." }, 400);
    }
    const email = normalizeEmail(rawEmail);
    const db = admin();

    const ip = getClientIp(req);
    // The code of the request send-reset-code answered, else this network's latest (CodeRequest).
    const by = await codeRequestFrom(body.request_id, ip);
    if (!by) return json({ error: INVALID_CODE }, 400);
    if (!(await withinIpLimit(db, ip, "reset-password", 5, 10))) {
      return json({ error: "Too many requests. Please try again later." }, 429);
    }
    if (!(await takeCodeTry(db, email, "reset", ip))) return json({ error: TOO_MANY_TRIES }, 429);

    if (!(await tryCode(db, email, code, "reset", by))) return json({ error: INVALID_CODE }, 400);

    const { data: userId, error: lookupError } = await db.rpc("auth_user_id_by_email", { p_email: email });
    if (lookupError) console.error("[reset-password] lookup failed:", lookupError);
    if (!userId) return json({ error: INVALID_CODE }, 400);

    const result = await setPasswordAndSignOut(db, userId as string, password);
    if (result.error) {
      // Never "ok": the reply says what did and didn't happen (resetFailureReply).
      console.error("[reset-password] failed:", result.error, { passwordChanged: result.passwordChanged });
      const reply = resetFailureReply(result);
      return json(reply.body, reply.status);
    }
    return json({ ok: true });
  } catch (err) {
    console.error("[reset-password] error:", err);
    reportProblem("reset-password", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
