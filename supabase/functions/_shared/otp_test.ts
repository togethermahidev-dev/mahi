// deno test supabase/functions/_shared/otp_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import {
  attemptPatch,
  bearerToken,
  codeRequestFrom,
  generateCode,
  getClientIp,
  isStrongPassword,
  isValidEmail,
  issueCode,
  MAX_ATTEMPTS,
  networkHash,
  resetFailureReply,
  setPasswordAndSignOut,
  serverKey,
  sha256,
  signupAgeProblem,
  signupUserAttributes,
  signupYearsProblem,
  takeCodeTry,
  takeRateSlot,
  TOO_MANY_TRIES,
  tryCode,
  tryVerifiedCode,
  withinIpLimit,
} from "./otp.ts";

const now = new Date("2026-09-23T12:00:00Z");
const RID = "6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b";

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

Deno.test("complete-signup without a password: the confirmed user has no password key at all", () => {
  const attrs = signupUserAttributes("a@b.co", undefined, now);
  assertEquals(attrs, {
    email: "a@b.co",
    email_confirm: true,
    app_metadata: { signup_via: "complete-signup", terms_accepted_at: "2026-09-23T12:00:00.000Z" },
  });
  assert(!("password" in attrs));
});

Deno.test("sign-up age in years: whole numbers from 13 to 120 are let in", () => {
  for (const age of [13, 14, 30, 120]) assertEquals(signupYearsProblem(age), null, String(age));
});

Deno.test("sign-up age in years: under 13 is refused with its own code", () => {
  for (const age of [12, 1, 0]) {
    assertEquals(signupYearsProblem(age), { code: "under_13", error: "You need to be 13 or older to use Mahi." }, String(age));
  }
});

Deno.test("sign-up age in years: not a whole number, or outside what a person can be, is refused", () => {
  for (const bad of [12.5, 13.1, 121, 500, -1, NaN, Infinity, "15", "", true, {}, [20]]) {
    assertEquals(signupYearsProblem(bad), { code: "invalid_age", error: "Enter a valid age." }, String(bad));
  }
});

Deno.test("sign-up age in years: no age at all is refused with its own code (a direct call can't skip it)", () => {
  for (const missing of [undefined, null]) {
    assertEquals(signupYearsProblem(missing), { code: "age_required", error: "Enter your age." }, String(missing));
  }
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
  assertEquals(await tryVerifiedCode(db, "a@b.co", "123456", { requestId: RID }), false);
  assertEquals(calls.find((c) => c[0] === "lte"), ["lte", "attempts", MAX_ATTEMPTS]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "signup"));
  assert(calls.some((c) => c[0] === "gt" && c[1] === "verified_at"));
  assert(calls.some((c) => c[0] === "eq" && c[1] === "request_id" && c[2] === RID), "only the request's own code");
});

Deno.test("code request: the id the app sends, else (old builds) the caller's network; anything else refuses", async () => {
  assertEquals(await codeRequestFrom(RID.toUpperCase(), "1.1.1.1"), { requestId: RID });
  assertEquals(await codeRequestFrom(undefined, "1.1.1.1"), { network: await sha256("1.1.1.1") });
  assertEquals(await networkHash("1.1.1.1"), await sha256("1.1.1.1"));
  for (const bad of ["", "r1", 5, {}, RID + "0"]) assertEquals(await codeRequestFrom(bad, "1.1.1.1"), null, String(bad));
});

Deno.test("open code: a try looks only at its own request's code, or its own network's", async () => {
  for (const [by, column, value] of [[{ requestId: RID }, "request_id", RID], [{ network: "n1" }, "network_hash", "n1"]] as const) {
    const { db, calls } = fakeDb([{ data: [], error: null }]);
    assertEquals(await tryCode(db, "a@b.co", "123456", "login", by), false);
    assert(calls.some((c) => c[0] === "eq" && c[1] === column && c[2] === value), column);
  }
});

Deno.test("checked code: a wrong code counts a try and is refused", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 2 };
  const { db, calls } = fakeDb([{ data: [row], error: null }, { data: [{ id: "r1" }], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "999999", { requestId: RID }), false);
  assertEquals(calls.find((c) => c[0] === "update"), ["update", { attempts: 3 }]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "attempts" && c[2] === 2), "only if nobody counted a try since");
});

Deno.test("checked code: the right code counts a try and passes", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 1 };
  const { db, calls } = fakeDb([{ data: [row], error: null }, { data: [{ id: "r1" }], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "111111", { requestId: RID }), true);
  const update = calls.find((c) => c[0] === "update")?.[1] as Record<string, unknown>;
  assertEquals(update.attempts, 2);
  // The stamp hook_require_verified_signup needs (20261008130000_security_followups).
  assert(typeof update.signup_claimed_at === "string", "the right code stamps the code as claimed");
});

Deno.test("checked code: the right code loses to a parallel try that was counted first", async () => {
  const row = { id: "r1", code_hash: await sha256("111111"), attempts: 1 };
  const { db } = fakeDb([{ data: [row], error: null }, { data: [], error: null }]);
  assertEquals(await tryVerifiedCode(db, "a@b.co", "111111", { requestId: RID }), false);
});

// A stand-in for the database calls: each rpc records its name and arguments and answers with
// the next queued result.
function fakeRpc(results: unknown[]) {
  const calls: [string, Record<string, unknown>][] = [];
  const db = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push([fn, args]);
      return Promise.resolve(results.shift());
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

Deno.test("address limit: counted and recorded in one database call (take_rate_slot)", async () => {
  const { db, calls } = fakeRpc([{ data: true, error: null }]);
  assertEquals(await withinIpLimit(db, "1.1.1.1", "verify-otp", 5, 10), true);
  assertEquals(calls, [["take_rate_slot", {
    p_key: "1.1.1.1", p_action: "verify-otp", p_per_minute: 5, p_per_hour: 10, p_per_day: null,
  }]]);
});

Deno.test("address limit: a full slot is refused", async () => {
  const { db } = fakeRpc([{ data: false, error: null }]);
  assertEquals(await withinIpLimit(db, "1.1.1.1", "verify-otp", 5, 10), false);
});

Deno.test("address limit: a failed record or count refuses, never lets through", async () => {
  for (const answer of [{ data: null, error: { message: "boom" } }, { data: null, error: null }, { data: "yes", error: null }]) {
    const { db } = fakeRpc([answer]);
    assertEquals(await withinIpLimit(db, "1.1.1.1", "send-otp", 5, 30), false, JSON.stringify(answer));
  }
});

Deno.test("day limit per account: one call, the day limit only", async () => {
  const { db, calls } = fakeRpc([{ data: true, error: null }]);
  assertEquals(await takeRateSlot(db, "user:u1", "didit-session", { perDay: 5 }), true);
  assertEquals(calls[0], ["take_rate_slot", {
    p_key: "user:u1", p_action: "didit-session", p_per_minute: null, p_per_hour: null, p_per_day: 5,
  }]);
});

Deno.test("code tries: one call per try, per email and address (take_code_try)", async () => {
  const { db, calls } = fakeRpc([{ data: true, error: null }]);
  assertEquals(await takeCodeTry(db, "a@b.co", "reset", "2.2.2.2"), true);
  assertEquals(calls, [["take_code_try", { p_email: "a@b.co", p_purpose: "reset", p_key: "2.2.2.2" }]]);
});

Deno.test("code tries: out of tries, or any failure, refuses", async () => {
  for (const answer of [{ data: false, error: null }, { data: null, error: { message: "boom" } }]) {
    const { db } = fakeRpc([answer]);
    assertEquals(await takeCodeTry(db, "a@b.co", "signup", "2.2.2.2"), false);
  }
  assertEquals(TOO_MANY_TRIES, "Too many tries. Please try again tomorrow.");
});

Deno.test("sending a code: every limit and the stored code in one call; the code's hash only", async () => {
  const { db, calls } = fakeRpc([{ data: { id: "r1", request_id: RID, alert: "email" }, error: null }]);
  const issued = await issueCode(db, "a@b.co", "signup", "3.3.3.3", "send-otp");
  assert("code" in issued);
  assertEquals(issued.id, "r1");
  assertEquals(issued.requestId, RID);
  assertEquals(issued.alert, "email");
  assert(/^\d{6}$/.test(issued.code));
  assertEquals(calls, [["issue_code", {
    p_email: "a@b.co", p_purpose: "signup", p_code_hash: await sha256(issued.code), p_key: "3.3.3.3", p_action: "send-otp",
  }]]);
});

Deno.test("sending a code: each refusal has its own words, all 429", async () => {
  const words: Record<string, string> = {
    network: "Too many requests. Please try again later.",
    tries: TOO_MANY_TRIES,
    minute: "Please wait a minute before asking for another code.",
    hour: "Too many codes requested. Please try again later.",
    busy: "We can't send codes right now. Please try again in a few minutes.",
  };
  for (const [refused, error] of Object.entries(words)) {
    const { db } = fakeRpc([{ data: { refused }, error: null }]);
    assertEquals(await issueCode(db, "a@b.co", "reset", "3.3.3.3", "send-reset-code"), { status: 429, refused, error });
  }
});

Deno.test("sending a code: a failed record, or an answer it can't read, is a 429 and sends nothing", async () => {
  for (const answer of [{ data: null, error: { message: "record failed" } }, { data: null, error: null }, { data: {}, error: null }, { data: { id: "r1" }, error: null }]) {
    const { db } = fakeRpc([answer]);
    const issued = await issueCode(db, "a@b.co", "reset", "3.3.3.3", "send-reset-code");
    assert(!("code" in issued), JSON.stringify(answer));
    assertEquals(issued.status, 429);
  }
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
