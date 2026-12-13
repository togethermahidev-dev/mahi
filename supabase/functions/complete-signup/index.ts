// complete-signup — creates the account once the email's code has been verified.
//
// Body: { email, password, code, date_of_birth, terms_accepted? }. The account is created only if
// verify-otp stamped a code for this email in the last 30 minutes AND the code sent here is that
// same code, so knowing someone's email is not enough to take the account in that window. Tries
// here count against the code's same five tries as verify-otp (tryVerifiedCode), so the code can't
// be guessed. The account is created already confirmed. The right code stamps the code row as
// claimed (tryVerifiedCode), and
// hook_require_verified_signup refuses an email sign-up without a stamp from the last 5 minutes,
// which keeps the public sign-up endpoint closed (20261008130000_security_followups). Deploy this
// right after that migration: it writes the new otp_codes.signup_claimed_at column.
// The password must pass the same rule as reset-password before the code is tried, so a weak
// password does not use up a try. Limits: none once this network address is out of sign-up tries
// on the email for the day, or every network is (takeCodeTry); 5 per network address per minute
// and 10 per hour.
// Age: no date of birth, under 13, or a date that isn't real or is in the future, is refused before
// the code is tried (code "date_of_birth_required" / "under_13" / "invalid_date_of_birth";
// signupAgeProblem). The date is only checked
// here; the app saves it with the profile, which moves it into profile_private. There is no phone
// number here: it is optional and saved with the profile too. terms_accepted: true stamps
// app_metadata.terms_accepted_at (the app shows "By continuing you agree to the Terms and Privacy
// Policy" at the first step).
import {
  admin,
  getClientIp,
  INVALID_CODE,
  isStrongPassword,
  isValidEmail,
  json,
  normalizeEmail,
  signupAgeProblem,
  signupUserAttributes,
  takeCodeTry,
  TOO_MANY_TRIES,
  tryVerifiedCode,
  withinIpLimit,
} from "../_shared/otp.ts";
import { readJsonBody } from "../_shared/body.ts";
import { reportProblem } from "../_shared/problems.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await readJsonBody(req);
    if (body instanceof Response) return body;
    const { email: rawEmail, password, code, date_of_birth, terms_accepted } = body;
    if (!isValidEmail(rawEmail)) return json({ error: "Valid email required" }, 400);
    if (!isStrongPassword(password)) {
      return json({ error: "Use 8 or more characters with two of: a capital letter, a number, a symbol." }, 400);
    }
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return json({ error: INVALID_CODE }, 400);
    const ageProblem = signupAgeProblem(date_of_birth, new Date());
    if (ageProblem) return json(ageProblem, 400);
    const email = normalizeEmail(rawEmail);
    const db = admin();

    const ip = getClientIp(req);
    if (!(await withinIpLimit(db, ip, "complete-signup", 5, 10))) {
      return json({ error: "Too many requests. Please try again later." }, 429);
    }
    if (!(await takeCodeTry(db, email, "signup", ip))) return json({ error: TOO_MANY_TRIES }, 429);

    if (!(await tryVerifiedCode(db, email, code))) {
      return json({ error: "Your code has expired. Go back and ask for a new one." }, 400);
    }

    const termsAcceptedAt = terms_accepted === true ? new Date() : undefined;
    const { data, error } = await db.auth.admin.createUser(
      signupUserAttributes(email, password, termsAcceptedAt),
    );
    if (error || !data.user) {
      if (error?.code === "email_exists") {
        return json({ error: "This email already has an account. Log in instead." }, 409);
      }
      console.error("[complete-signup] createUser failed:", error);
      return json({ error: "Failed to create account. Please try again." }, 500);
    }

    return json({ ok: true, user: { id: data.user.id, email: data.user.email } });
  } catch (err) {
    console.error("[complete-signup] error:", err);
    reportProblem("complete-signup", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
