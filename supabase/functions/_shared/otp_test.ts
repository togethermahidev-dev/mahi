// deno test supabase/functions/_shared/otp_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import {
  attemptPatch,
  bearerToken,
  emailLimitMessage,
  generateCode,
  getClientIp,
  isStrongPassword,
  isValidEmail,
  MAX_ATTEMPTS,
  outOfTriesToday,
  resetFailureReply,
  setPasswordAndSignOut,
  serverKey,
  sha256,
  signupAgeProblem,
  signupUserAttributes,
  TOO_MANY_TRIES,
  TRIES_PER_DAY,
  triesUsedUp,
  tryVerifiedCode,
} from "./otp.ts";

const now = new Date("2026-09-23T12:00:00Z");

Deno.test("codes are 6 digits, leading zeros kept", () => {
  for (let i = 0; i < 500; i++) assert(/^\d{6}$/.test(generateCode()));
});

Deno.test("sha256 matches the known hash", async () => {
  assertEquals(await sha256("123456"), "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92");
});

Deno.test("right code: used and stamped verified", () => {
  assertEquals(attemptPatch({ hashMatches: true, attempts: 0, now }), {
    attempts: 1, used: true, verified_at: now.toISOString(),
  });
});

Deno.test("wrong code: counts the try, stays open", () => {
  assertEquals(attemptPatch({ hashMatches: false, attempts: 0, now }), { attempts: 1, used: false });
});

Deno.test("last wrong try locks the code and never stamps it verified", () => {
  assertEquals(attemptPatch({ hashMatches: false, attempts: MAX_ATTEMPTS - 1, now }), {
    attempts: MAX_ATTEMPTS, used: true,
  });
});

Deno.test("email check", () => {
  assert(isValidEmail("a@b.co"));
  assert(!isValidEmail("a@b"));
  assert(!isValidEmail("a b@c.co"));
  assert(!isValidEmail(42));
});

Deno.test("email check: refuses characters that could break out of a header or a page, and over 254", () => {
  for (const c of ["<", ">", ",", ";", '"', "(", ")"]) {
    assert(!isValidEmail(`a${c}b@c.co`), `local part with ${c}`);
    assert(!isValidEmail(`ab@c${c}d.co`), `domain with ${c}`);
  }
  assert(!isValidEmail("a@b.co>, x@y.co"));
  assert(isValidEmail("o'brien@example.com"), "an apostrophe is a real address character");
  const domain = "@" + "d".repeat(60) + ".co";
  assert(isValidEmail("a".repeat(254 - domain.length) + domain), "254 characters is fine");
  assert(!isValidEmail("a".repeat(255 - domain.length) + domain), "255 is not");
});

Deno.test("client address: Cloudflare header first, then the last forwarded hop", () => {
  const req = (h: Record<string, string>) => new Request("http://x", { headers: h });
  assertEquals(getClientIp(req({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" })), "1.1.1.1");
  assertEquals(getClientIp(req({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" })), "2.2.2.2");
  assertEquals(getClientIp(req({})), "unknown");
});

Deno.test("new password: same rule as the app (8+ characters, two of upper case, digit, symbol)", () => {
  assert(!isStrongPassword("Ab1!"));
  assert(!isStrongPassword("abcdefgh"));
  assert(!isStrongPassword("Abcdefgh"));
  assert(isStrongPassword("Abcdefg1"));
  assert(isStrongPassword("abcdef1!"));
  assert(isStrongPassword("Abcdef1!"));
  assert(!isStrongPassword(undefined));
});

Deno.test("signed-in caller: the token from the Authorization header", () => {
  const req = (h: Record<string, string>) => new Request("http://x", { headers: h });
  assertEquals(bearerToken(req({ Authorization: "Bearer abc.def" })), "abc.def");
  assertEquals(bearerToken(req({ authorization: "bearer  xyz " })), "xyz");
  assertEquals(bearerToken(req({ Authorization: "Basic abc" })), null);
  assertEquals(bearerToken(req({})), null);
});

// A stand-in for the Supabase client: every query step records itself, and awaiting a query
// gives the next queued result.
function fakeDb(results: unknown[]) {
  const calls: unknown[][] = [];
  const query = (first: unknown[]) => {
    calls.push(first);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt", "gte", "is", "lt", "lte", "order", "limit", "update"]) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.then = (resolve: (v: unknown) => void) => resolve(results.shift());
    return q;
  };
  return { db: { from: (t: string) => query(["from", t]) } as unknown as SupabaseClient, calls };
}

Deno.test("complete-signup creates a confirmed user with the marker the sign-up hook needs", () => {
  assertEquals(signupUserAttributes("a@b.co", "Secret1!"), {
    email: "a@b.co",
    password: "Secret1!",
    email_confirm: true,
    app_metadata: { signup_via: "complete-signup" },
  });
});

Deno.test("complete-signup stamps when the terms were agreed, next to the marker", () => {
  assertEquals(signupUserAttributes("a@b.co", "Secret1!", now), {
    email: "a@b.co",
    password: "Secret1!",
    email_confirm: true,
    app_metadata: { signup_via: "complete-signup", terms_accepted_at: "2026-09-23T12:00:00.000Z" },
  });
});

Deno.test("sign-up age: 13 or older today is let in", () => {
  // now is 2026-09-23
  assertEquals(signupAgeProblem("2013-09-23", now), null);
  assertEquals(signupAgeProblem("1990-01-01", now), null);
});

Deno.test("sign-up age: a day short of 13 is refused with its own code", () => {
  assertEquals(signupAgeProblem("2013-09-24", now), {
    code: "under_13",
    error: "You need to be 13 or older to use Mahi.",
  });
  assertEquals(signupAgeProblem("2020-01-01", now)?.code, "under_13");
});

Deno.test("sign-up age: a date that isn't real, is in the future or isn't a date is refused", () => {
  for (const bad of ["2001-02-30", "2001-13-01", "2027-01-01", "01/02/2001", "", 20010101, {}, "1850-01-01"]) {
    assertEquals(signupAgeProblem(bad, now), {
      code: "invalid_date_of_birth",
      error: "Enter a valid date of birth.",
    }, String(bad));
  }
});

Deno.test("sign-up age: no date at all is refused with its own code (a direct call can't skip the check)", () => {
  for (const missing of [undefined, null]) {
    assertEquals(signupAgeProblem(missing, now), {
      code: "date_of_birth_required",
      error: "Enter your date of birth.",
    }, String(missing));
  }
});

Deno.test("checked code: only one inside the five tries is looked up", async () => {
  const { db, calls } = fakeDb([{ data: [], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "123456"), false);
  assertEquals(calls.find((c) => c[0] === "lte"), ["lte", "attempts", MAX_ATTEMPTS]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "signup"));
  assert(calls.some((c) => c[0] === "gt" && c[1] === "verified_at"));
});

Deno.test("checked code: a wrong code counts a try and is refused", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 2 };
  const { db, calls } = fakeDb([{ data: [row], error: null }, { data: [{ id: "r1" }], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "999999"), false);
  assertEquals(calls.find((c) => c[0] === "update"), ["update", { attempts: 3 }]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "attempts" && c[2] === 2), "only if nobody counted a try since");
});

Deno.test("checked code: the right code counts a try and passes", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 1 };
  const { db, calls } = fakeDb([{ data: [row], error: null }, { data: [{ id: "r1" }], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "111111"), true);
  const update = calls.find((c) => c[0] === "update")?.[1] as Record<string, unknown>;
  assertEquals(update.attempts, 2);
  // The stamp hook_require_verified_signup needs (20261008130000_security_followups).
  assert(typeof update.signup_claimed_at === "string", "the right code stamps the code as claimed");
});

Deno.test("checked code: the right code loses to a parallel try that was counted first", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 1 };
  const { db } = fakeDb([{ data: [row], error: null }, { data: [], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "111111"), false);
});

Deno.test("daily cap: wrong tries add up across codes, refused from the fifteenth", () => {
  assertEquals(TRIES_PER_DAY, 15);
  assert(!triesUsedUp([]));
  assert(!triesUsedUp([{ attempts: 5 }, { attempts: 5 }, { attempts: 4 }]));
  assert(triesUsedUp([{ attempts: 5 }, { attempts: 5 }, { attempts: 5 }]));
  assert(triesUsedUp([{ attempts: 5 }, { attempts: 5 }, { attempts: 3 }, { attempts: 2 }]));
});

Deno.test("daily cap: counts only this email's never-verified codes of this kind from the last 24 hours", async () => {
  const { db, calls } = fakeDb([{ data: [{ attempts: 5 }, { attempts: 5 }, { attempts: 5 }], error: null }]);
  const before = Date.now();
  assertEquals(await outOfTriesToday(db, "a@b.co", "reset"), true);
  assertEquals(calls.find((c) => c[0] === "select"), ["select", "attempts"]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "email" && c[2] === "a@b.co"));
  assert(calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "reset"));
  assert(calls.some((c) => c[0] === "is" && c[1] === "verified_at" && c[2] === null), "right tries stamp verified_at");
  const since = calls.find((c) => c[0] === "gte" && c[1] === "created_at")?.[2] as string;
  assert(Math.abs(before - Date.parse(since) - 24 * 3_600_000) < 5_000, "the last 24 hours");
});

Deno.test("daily cap: under the cap, tries go ahead", async () => {
  const { db } = fakeDb([{ data: [{ attempts: 4 }], error: null }]);
  assertEquals(await outOfTriesToday(db, "a@b.co", "signup"), false);
});

Deno.test("daily cap: refuses when the lookup fails", async () => {
  const { db } = fakeDb([{ data: null, error: { message: "boom" } }]);
  assertEquals(await outOfTriesToday(db, "a@b.co", "signup"), true);
});

Deno.test("sending a code: refused for the day once the email is out of tries", async () => {
  const { db } = fakeDb([{ data: [{ attempts: 5 }, { attempts: 5 }, { attempts: 5 }], error: null }]);
  assertEquals(await emailLimitMessage(db, "a@b.co", "signup"), TOO_MANY_TRIES);
  assertEquals(TOO_MANY_TRIES, "Too many tries. Please try again tomorrow.");
});

Deno.test("sending a code: with tries left, the minute and hour limits still apply", async () => {
  const { db } = fakeDb([{ data: [], error: null }, { count: 1 }]);
  assertEquals(await emailLimitMessage(db, "a@b.co", "reset"), "Please wait a minute before asking for another code.");
});

function fakeAdmin(updateError: unknown, rpcErrors: unknown[] = []) {
  const calls: unknown[][] = [];
  const db = {
    auth: {
      admin: {
        updateUserById: (id: string, attrs: unknown) => {
          calls.push(["updateUserById", id, attrs]);
          return Promise.resolve({ error: updateError });
        },
      },
    },
    rpc: (fn: string, args: unknown) => {
      calls.push(["rpc", fn, args]);
      return Promise.resolve({ error: rpcErrors.shift() ?? null });
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

const signOut = ["rpc", "revoke_user_sessions", { p_user: "u1" }];

Deno.test("new password: every session signed out, password set, then signed out again", async () => {
  const { db, calls } = fakeAdmin(null);
  assertEquals(await setPasswordAndSignOut(db, "u1", "Secret1!"), { error: null, passwordChanged: true, signedOut: true });
  assertEquals(calls, [signOut, ["updateUserById", "u1", { password: "Secret1!" }], signOut]);
});

Deno.test("new password: not changed when the first sign-out fails", async () => {
  const failure = { message: "no function" };
  const { db, calls } = fakeAdmin(null, [failure]);
  const result = await setPasswordAndSignOut(db, "u1", "Secret1!");
  assertEquals(result.error as unknown, failure);
  assertEquals(result.passwordChanged, false);
  assertEquals(result.signedOut, false);
  assertEquals(calls, [signOut]);
});

Deno.test("new password: a failed change reports failure and signs out nobody else", async () => {
  const failure = { message: "boom" };
  const { db, calls } = fakeAdmin(failure);
  const result = await setPasswordAndSignOut(db, "u1", "Secret1!");
  assertEquals(result.error as unknown, failure);
  assertEquals(result.passwordChanged, false);
  // The first sign-out went through, so every phone is already logged out: the reply must say so.
  assertEquals(result.signedOut, true);
  assertEquals(calls.length, 2);
});

Deno.test("reset reply: password not changed but every phone logged out says exactly that, never ok", () => {
  const reply = resetFailureReply({ passwordChanged: false, signedOut: true });
  assertEquals(reply.status, 500);
  assertEquals(reply.body.signedOut, true);
  assertEquals(reply.body.passwordChanged, undefined);
  assert(/password was not changed/i.test(reply.body.error));
  assert(/logged out/i.test(reply.body.error));
  assert(/new code/i.test(reply.body.error));
});

Deno.test("reset reply: nothing happened, and password changed but others still in, each say so", () => {
  const nothing = resetFailureReply({ passwordChanged: false, signedOut: false });
  assertEquals(nothing.body, { error: "Couldn't change your password. Ask for a new code and try again." });
  const changed = resetFailureReply({ passwordChanged: true, signedOut: false });
  assertEquals(changed.body.passwordChanged, true);
  assert(/password was changed/i.test(changed.body.error));
  for (const r of [nothing, changed]) assertEquals(r.status, 500);
});

Deno.test("new password: a failed sign-out after the change is reported, never success", async () => {
  const failure = { message: "timeout" };
  const { db } = fakeAdmin(null, [null, failure]);
  const result = await setPasswordAndSignOut(db, "u1", "Secret1!");
  assertEquals(result.error as unknown, failure);
  assertEquals(result.passwordChanged, true);
});

Deno.test("server key: the new secret key first ('default', else the first one)", () => {
  const env = (vars: Record<string, string>) => (k: string) => vars[k];
  assertEquals(serverKey(env({
    SUPABASE_SECRET_KEYS: JSON.stringify({ other: "sb_secret_o", default: "sb_secret_d" }),
    SUPABASE_SERVICE_ROLE_KEY: "old",
  })), "sb_secret_d");
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: JSON.stringify({ mahi: "sb_secret_m" }) })), "sb_secret_m");
});

Deno.test("server key: falls back to the old service-role key when there is no usable new one", () => {
  const env = (vars: Record<string, string>) => (k: string) => vars[k];
  assertEquals(serverKey(env({ SUPABASE_SERVICE_ROLE_KEY: "old" })), "old");
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: "not json", SUPABASE_SERVICE_ROLE_KEY: "old" })), "old");
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: "{}", SUPABASE_SERVICE_ROLE_KEY: "old" })), "old");
  assertEquals(serverKey(env({ SUPABASE_SECRET_KEYS: '{"default": 5}', SUPABASE_SERVICE_ROLE_KEY: "old" })), "old");
  assertEquals(serverKey(env({})), "");
});
