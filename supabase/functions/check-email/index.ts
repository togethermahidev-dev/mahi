// check-email — does this email already have an account? A hint on the sign-up form only.
//
// Body: { email }. Answers { exists } from the server-only SQL function auth_user_id_by_email
// (one lookup, whatever the number of users; listUsers only ever read the first 50). Never blocks
// sign-up: bad input, any error, or more than 10 a minute or 30 an hour from one network address
// answers { exists: false }, so it can't be used to sweep a list of emails.
import { admin, getClientIp, isValidEmail, json, normalizeEmail, withinIpLimit } from "../_shared/otp.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { email } = body;
    if (!isValidEmail(email)) return json({ exists: false });

    const db = admin();
    if (!(await withinIpLimit(db, getClientIp(req), "check-email", 10, 30))) return json({ exists: false });

    const { data: userId, error } = await db.rpc("auth_user_id_by_email", { p_email: normalizeEmail(email) });
    if (error) {
      console.error("check-email lookup failed:", error);
      return json({ exists: false });
    }
    return json({ exists: !!userId });
  } catch (err) {
    console.error("check-email error:", err);
    reportProblem("check-email", err);
    return json({ exists: false });
  }
});
