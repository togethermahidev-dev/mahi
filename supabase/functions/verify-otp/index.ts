// verify-otp — checks a typed sign-up code on the server.
//
// Body: { email, code, request_id? }. Tries the open sign-up code of that request (send-otp's
// request_id; old builds send none: then the latest code asked from the same network, so a
// stranger elsewhere can't use up the person's code; see CodeRequest in otp.ts). On a
// match the code is spent and stamped verified_at, which complete-signup and
// hook_require_verified_signup accept for 30 minutes. Five wrong tries spend the code. Every
// failure returns the same message, so it cannot be used to learn which emails have codes.
// Limits: 10 tries a day per email from one network address, other networks never count (takeCodeTry);
// 5 per network address per minute and 10 per hour.
import {
  admin,
  codeRequestFrom,
  getClientIp,
  INVALID_CODE,
  isValidEmail,
  json,
  normalizeEmail,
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
    const { email: rawEmail, code } = body;
    if (!isValidEmail(rawEmail)) return json({ error: "Valid email required" }, 400);
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return json({ error: "Enter the 6-digit code." }, 400);

    const email = normalizeEmail(rawEmail);
    const db = admin();

    const ip = getClientIp(req);
    const by = await codeRequestFrom(body.request_id, ip);
    if (!by) return json({ error: INVALID_CODE }, 400);
    if (!(await withinIpLimit(db, ip, "verify-otp", 5, 10))) {
      return json({ error: "Too many requests. Please try again later." }, 429);
    }
    if (!(await takeCodeTry(db, email, "signup", ip))) return json({ error: TOO_MANY_TRIES }, 429);

    if (!(await tryCode(db, email, code, "signup", by))) return json({ error: INVALID_CODE }, 400);
    return json({ verified: true });
  } catch (err) {
    console.error("[verify-otp] error:", err);
    reportProblem("verify-otp", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
