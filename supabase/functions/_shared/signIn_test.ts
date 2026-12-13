// deno test supabase/functions/_shared/signIn_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { INVALID_CODE, sha256, TOO_MANY_TRIES } from "./otp.ts";
import {
  CODE_EMAILS,
  completeSignup,
  inBackground,
  LOG_IN_FAILED,
  logInWithCode,
  readSignupRequest,
  sendCode,
  type SendDeps,
  TOKEN_TYPE,
} from "./signIn.ts";

const now = new Date("2026-12-13T12:00:00Z");
const IP = "198.51.100.7";
const RID = "6f1c2a9e-3b4d-4e5f-8a7b-1c2d3e4f5a6b";

type Answer = { data?: unknown; error?: unknown };

// A stand-in for the server client. rpc answers by function name; each awaited table query takes
// the next answer from `rows`; the admin calls answer as given. Every step is recorded.
function fakeDb(opts: {
  rpc?: Record<string, Answer>;
  rows?: Answer[];
  createUser?: Answer;
  generateLink?: Answer;
  getUserById?: Answer;
  deleteUser?: Answer;
} = {}) {
  const calls: unknown[][] = [];
  const rows = [...(opts.rows ?? [])];
  const query = (table: string) => {
    calls.push(["from", table]);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt", "lt", "lte", "order", "limit", "update", "delete", "insert", "maybeSingle"]) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(rows.shift() ?? { data: null, error: null }).then(resolve, reject);
    return q;
  };
  const admin = (name: string, answer: Answer | undefined) => (...args: unknown[]) => {
    calls.push([name, ...args]);
    return Promise.resolve(answer ?? { data: null, error: { message: "not set up" } });
  };
  const db = {
    from: query,
    rpc: (fn: string, args: unknown) => {
      calls.push(["rpc", fn, args]);
      return Promise.resolve(opts.rpc?.[fn] ?? { data: null, error: { message: "no such function" } });
    },
    auth: {
      admin: {
        createUser: admin("createUser", opts.createUser),
        generateLink: admin("generateLink", opts.generateLink),
        getUserById: admin("getUserById", opts.getUserById),
        deleteUser: admin("deleteUser", opts.deleteUser),
      },
    },
  } as unknown as SupabaseClient;
  const rpcNames = () => calls.filter((c) => c[0] === "rpc").map((c) => c[1]);
  const named = (name: string) => calls.filter((c) => c[0] === name);
  return { db, calls, rpcNames, named };
}

const LIMITS_OK = { take_rate_slot: { data: true, error: null }, take_code_try: { data: true, error: null } };
const token = (userId: string) => ({
  data: { properties: { hashed_token: "hashed-token-1", verification_type: "magiclink" }, user: { id: userId } },
  error: null,
});
const reports = () => {
  const seen: unknown[] = [];
  return { seen, report: (err: unknown) => seen.push(err) };
};

// ── complete-signup: the two request shapes ──────────────────────────────────────────────────

Deno.test("sign-up request: with a password it is the old builds' request, checked exactly as before", () => {
  const ok = readSignupRequest(
    { email: " A@B.co ", password: "Secret1!", code: "123456", date_of_birth: "1990-01-01", terms_accepted: true },
    now,
  );
  assertEquals(ok, { kind: "password", email: "a@b.co", code: "123456", password: "Secret1!", termsAccepted: true });
  // The date of birth is still required and checked there; an age is not looked at.
  assertEquals(readSignupRequest({ email: "a@b.co", password: "Secret1!", code: "123456", age: 30 }, now), {
    status: 400,
    body: { code: "date_of_birth_required", error: "Enter your date of birth." },
  });
  assertEquals(
    readSignupRequest({ email: "a@b.co", password: "weak", code: "123456", date_of_birth: "1990-01-01" }, now),
    { status: 400, body: { error: "Use 8 or more characters with two of: a capital letter, a number, a symbol." } },
  );
});

Deno.test("sign-up request: without a password it takes an age, and no date of birth is needed", () => {
  assertEquals(readSignupRequest({ email: "a@b.co", code: "123456", age: 13 }, now), {
    kind: "code", email: "a@b.co", code: "123456", termsAccepted: false,
  });
  assertEquals(readSignupRequest({ email: "a@b.co", code: "123456", age: 40, terms_accepted: true }, now), {
    kind: "code", email: "a@b.co", code: "123456", termsAccepted: true,
  });
});

Deno.test("sign-up request without a password: a missing, young or impossible age is refused with its code", () => {
  const ask = (age: unknown) => readSignupRequest({ email: "a@b.co", code: "123456", age }, now);
  assertEquals(ask(undefined), { status: 400, body: { code: "age_required", error: "Enter your age." } });
  assertEquals(ask(12), { status: 400, body: { code: "under_13", error: "You need to be 13 or older to use Mahi." } });
  assertEquals(ask(121), { status: 400, body: { code: "invalid_age", error: "Enter a valid age." } });
  assertEquals(ask(14.5), { status: 400, body: { code: "invalid_age", error: "Enter a valid age." } });
});

Deno.test("complete-signup without a password: a bad age is refused before the code is tried (no try used)", async () => {
  for (const age of [undefined, 12, 121, 20.5, "20"]) {
    const { db, calls } = fakeDb({ rpc: LIMITS_OK });
    const r = await completeSignup(db, { email: "a@b.co", code: "123456", age }, IP, now, () => {});
    assertEquals(r.status, 400, String(age));
    assertEquals(calls, [], `nothing was counted or looked up for age ${String(age)}`);
  }
});

Deno.test("complete-signup without a password: confirmed account with no password, then a one-time sign-in token", async () => {
  const row = { id: "c1", code_hash: await sha256("123456"), attempts: 1 };
  const { db, named, rpcNames, calls } = fakeDb({
    rpc: LIMITS_OK,
    rows: [{ data: [row], error: null }, { data: [{ id: "c1" }], error: null }],
    createUser: { data: { user: { id: "u-new", email: "a@b.co" } }, error: null },
    generateLink: token("u-new"),
  });
  const r = await completeSignup(
    db,
    { email: "A@b.co", code: "123456", age: 30, terms_accepted: true, request_id: RID },
    IP,
    now,
    () => {},
  );
  assertEquals(r, { status: 200, body: { token_hash: "hashed-token-1" } });
  assert(calls.some((c) => c[0] === "eq" && c[1] === "request_id" && c[2] === RID), "only the code of this request");
  assertEquals(rpcNames(), ["take_rate_slot", "take_code_try"]);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "signup"), "only a sign-up code finishes a sign-up");
  const attrs = named("createUser")[0][1] as Record<string, unknown>;
  assertEquals(attrs, {
    email: "a@b.co",
    email_confirm: true,
    app_metadata: { signup_via: "complete-signup", terms_accepted_at: now.toISOString() },
  });
  assert(!("password" in attrs), "no password at all");
  assertEquals(named("generateLink"), [["generateLink", { type: "magiclink", email: "a@b.co" }]]);
});

Deno.test("complete-signup with a password (old builds): the old answer, the password set, no token", async () => {
  const row = { id: "c1", code_hash: await sha256("123456"), attempts: 0 };
  const { db, named } = fakeDb({
    rpc: LIMITS_OK,
    rows: [{ data: [row], error: null }, { data: [{ id: "c1" }], error: null }],
    createUser: { data: { user: { id: "u-old", email: "a@b.co" } }, error: null },
  });
  const r = await completeSignup(
    db,
    { email: "a@b.co", password: "Secret1!", code: "123456", date_of_birth: "1990-01-01" },
    IP,
    now,
    () => {},
  );
  assertEquals(r, { status: 200, body: { ok: true, user: { id: "u-old", email: "a@b.co" } } });
  assertEquals((named("createUser")[0][1] as Record<string, unknown>).password, "Secret1!");
  assertEquals(named("generateLink"), []);
});

Deno.test("complete-signup with no request id (old builds): only a code asked from the same network", async () => {
  const { db, calls } = fakeDb({ rpc: LIMITS_OK, rows: [{ data: [], error: null }] });
  const r = await completeSignup(db, { email: "a@b.co", code: "123456", age: 30 }, IP, now, () => {});
  assertEquals(r.status, 400);
  const net = await sha256(IP);
  assert(calls.some((c) => c[0] === "eq" && c[1] === "network_hash" && c[2] === net));
  assert(!calls.some((c) => c[0] === "eq" && c[1] === "request_id"));
});

Deno.test("complete-signup: a request id that isn't an id is refused before anything is counted", async () => {
  const { db, calls } = fakeDb({ rpc: LIMITS_OK });
  const r = await completeSignup(db, { email: "a@b.co", code: "123456", age: 30, request_id: "x" }, IP, now, () => {});
  assertEquals(r.status, 400);
  assertEquals(calls, []);
});

// ── complete-signup: the profile in the same call ─────────────────────────────────────────────

const PROFILE = { username: " Sam_Lee ", first_name: "Sam", last_name: "Lee" };
async function signUpWithProfile(opts: {
  profile?: unknown;
  available?: Answer;
  insert?: Answer;
  deleteUser?: Answer;
  createUser?: Answer;
}) {
  const row = { id: "c1", code_hash: await sha256("123456"), attempts: 1 };
  const fake = fakeDb({
    rpc: { ...LIMITS_OK, username_available: opts.available ?? { data: true, error: null } },
    rows: [{ data: [row], error: null }, { data: [{ id: "c1" }], error: null }, opts.insert ?? { data: null, error: null }],
    createUser: opts.createUser ?? { data: { user: { id: "u-new", email: "a@b.co" } }, error: null },
    generateLink: token("u-new"),
    deleteUser: opts.deleteUser ?? { data: {}, error: null },
  });
  const r = reports();
  const reply = await completeSignup(
    fake.db,
    { email: "a@b.co", code: "123456", age: 30, request_id: RID, profile: opts.profile ?? PROFILE },
    IP,
    now,
    r.report,
  );
  return { reply, ...fake, reported: r.seen };
}

Deno.test("complete-signup with a profile: the username is checked, the account made, then its profile row", async () => {
  const { reply, named, calls, rpcNames } = await signUpWithProfile({});
  assertEquals(reply, { status: 200, body: { token_hash: "hashed-token-1" } });
  assertEquals(rpcNames(), ["take_rate_slot", "take_code_try", "username_available"]);
  assertEquals(calls.find((c) => c[0] === "rpc" && c[1] === "username_available")?.[2], { p_username: "sam_lee" });
  assertEquals(calls.find((c) => c[0] === "insert")?.[1], {
    id: "u-new",
    username: "sam_lee",
    first_name: "Sam",
    last_name: "Lee",
  });
  assert(calls.some((c) => c[0] === "from" && c[1] === "profiles"));
  assertEquals(named("deleteUser"), []);
});

Deno.test("complete-signup with a profile: a taken or kept username is a 409 before the code is tried", async () => {
  const { reply, named, calls } = await signUpWithProfile({ available: { data: false, error: null } });
  assertEquals(reply.status, 409);
  assertEquals(reply.body.code, "username_taken");
  assertEquals(named("createUser"), []);
  assert(!calls.some((c) => c[0] === "from" && c[1] === "otp_codes"), "no code try used");
});

Deno.test("complete-signup with a profile: a username that breaks the rules is a 400 before anything is counted", async () => {
  for (const username of ["ab", "has space", "x".repeat(31), "émile", 5, undefined]) {
    const { reply, calls } = await signUpWithProfile({ profile: { ...PROFILE, username } });
    assertEquals(reply.status, 400, String(username));
    assertEquals(reply.body.code, "invalid_username");
    assertEquals(calls, []);
  }
  const { reply } = await signUpWithProfile({ profile: { ...PROFILE, first_name: 7 } });
  assertEquals(reply.status, 400);
});

Deno.test("complete-signup with a profile: a profile that can't be saved removes the new account", async () => {
  const taken = await signUpWithProfile({ insert: { data: null, error: { code: "23505", message: "dup" } } });
  assertEquals(taken.reply.status, 409);
  assertEquals(taken.reply.body.code, "username_taken");
  assertEquals(taken.named("deleteUser"), [["deleteUser", "u-new"]]);
  assertEquals(taken.named("generateLink"), [], "no token for a removed account");

  const broken = await signUpWithProfile({ insert: { data: null, error: { code: "XX000", message: "boom" } } });
  assertEquals(broken.reply.status, 500);
  assertEquals(broken.named("deleteUser"), [["deleteUser", "u-new"]]);

  const stuck = await signUpWithProfile({
    insert: { data: null, error: { code: "XX000", message: "boom" } },
    deleteUser: { data: null, error: { message: "down" } },
  });
  assertEquals(stuck.reply.status, 500);
  assertEquals(stuck.reported.length, 1, "staff hear of an account left with no profile");
});

Deno.test("complete-signup: an email that already has an account is a 409 with its own code", async () => {
  const { reply } = await signUpWithProfile({ createUser: { data: { user: null }, error: { code: "email_exists" } } });
  assertEquals(reply.status, 409);
  assertEquals(reply.body.code, "email_exists");
});

Deno.test("complete-signup: a wrong or unchecked code makes no account", async () => {
  const row = { id: "c1", code_hash: await sha256("111111"), attempts: 1 };
  const { db, named } = fakeDb({
    rpc: LIMITS_OK,
    rows: [{ data: [row], error: null }, { data: [{ id: "c1" }], error: null }],
  });
  const r = await completeSignup(db, { email: "a@b.co", code: "999999", age: 30 }, IP, now, () => {});
  assertEquals(r, { status: 400, body: { error: "Your code has expired. Go back and ask for a new one." } });
  assertEquals(named("createUser"), []);
});

Deno.test("complete-signup without a password: no token made means a clear 500, reported, never a token", async () => {
  for (const generateLink of [{ data: null, error: { status: 500, code: "unexpected_failure" } }, token("someone-else")]) {
    const row = { id: "c1", code_hash: await sha256("123456"), attempts: 1 };
    const { db } = fakeDb({
      rpc: LIMITS_OK,
      rows: [{ data: [row], error: null }, { data: [{ id: "c1" }], error: null }],
      createUser: { data: { user: { id: "u-new", email: "a@b.co" } }, error: null },
      generateLink,
    });
    const { seen, report } = reports();
    const r = await completeSignup(db, { email: "a@b.co", code: "123456", age: 30 }, IP, now, report);
    assertEquals(r.status, 500);
    assertEquals(r.body.code, "log_in_needed");
    assert(!("token_hash" in r.body));
    assertEquals(seen.length, 1);
  }
});

// ── send-otp ──────────────────────────────────────────────────────────────────────────────────

function sendDeps(sendResult: Promise<boolean> = Promise.resolve(true)) {
  const sent: unknown[][] = [];
  const tasks: Promise<unknown>[] = [];
  const { seen, report } = reports();
  const deps: SendDeps = {
    send: (email, purpose, code) => {
      sent.push([email, purpose, code]);
      return sendResult;
    },
    background: (task) => tasks.push(task),
    report,
  };
  return { deps, sent, tasks, reported: seen };
}

Deno.test("send-otp: no purpose is a sign-up code, sent before the answer, as today", async () => {
  const { db, calls } = fakeDb({ rpc: { issue_code: { data: { id: "r1", request_id: RID }, error: null } } });
  const { deps, sent, tasks } = sendDeps();
  assertEquals(await sendCode(db, { email: "A@b.co" }, IP, deps), { status: 200, body: { sent: true, request_id: RID } });
  const issue = calls.find((c) => c[0] === "rpc")?.[2] as Record<string, unknown>;
  assertEquals([issue.p_email, issue.p_purpose, issue.p_action], ["a@b.co", "signup", "send-otp"]);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].slice(0, 2), ["a@b.co", "signup"]);
  assertEquals(tasks.length, 0);
  assert(!calls.some((c) => c[1] === "auth_user_id_by_email"), "a sign-up code never looks up accounts");
});

Deno.test("send-otp: a sign-up code that could not be sent is forgotten (500), as today", async () => {
  const { db, calls } = fakeDb({ rpc: { issue_code: { data: { id: "r1", request_id: RID }, error: null } } });
  const { deps } = sendDeps(Promise.resolve(false));
  assertEquals(await sendCode(db, { email: "a@b.co", purpose: "signup" }, IP, deps), {
    status: 500,
    body: { error: "Failed to send email. Please try again." },
  });
  assert(calls.some((c) => c[0] === "delete") && calls.some((c) => c[0] === "eq" && c[1] === "id" && c[2] === "r1"));
});

Deno.test("send-otp: an unknown kind of code or a bad email is refused before anything is counted", async () => {
  for (const body of [{ email: "a@b.co", purpose: "reset" }, { email: "a@b.co", purpose: 1 }, { email: "nope", purpose: "login" }]) {
    const { db, calls } = fakeDb();
    const r = await sendCode(db, body, IP, sendDeps().deps);
    assertEquals(r.status, 400, JSON.stringify(body));
    assertEquals(calls, []);
  }
});

Deno.test("send-otp log-in code: the same answer and the same work whether or not the email has an account", async () => {
  const run = async (userId: string | null) => {
    const fake = fakeDb({
      rpc: { issue_code: { data: { id: "r1", request_id: RID }, error: null }, auth_user_id_by_email: { data: userId, error: null } },
    });
    const d = sendDeps();
    const reply = await sendCode(fake.db, { email: "a@b.co", purpose: "login" }, IP, d.deps);
    await Promise.all(d.tasks);
    return { reply, fake, d };
  };
  const known = await run("u1");
  const unknown = await run(null);
  assertEquals(known.reply, { status: 200, body: { sent: true, request_id: RID } });
  assertEquals(unknown.reply, known.reply, "identical answer");
  // Each code is random, so its hash is left out of the comparison.
  const work = (calls: unknown[][]) => JSON.stringify(calls).replace(/"p_code_hash":"[0-9a-f]{64}"/g, '"p_code_hash":"…"');
  assertEquals(work(unknown.fake.calls), work(known.fake.calls), "identical database work, the code stored either way");
  const issue = known.fake.calls.find((c) => c[1] === "issue_code")?.[2] as Record<string, unknown>;
  assertEquals([issue.p_purpose, issue.p_action], ["login", "send-otp-login"]);
  assertEquals(known.d.sent.map((s) => s.slice(0, 2)), [["a@b.co", "login"]], "emailed only when the account exists");
  assertEquals(unknown.d.sent, []);
});

Deno.test("send-otp log-in code: the answer never waits for the email (so its timing can't tell either)", async () => {
  const { db } = fakeDb({
    rpc: { issue_code: { data: { id: "r1", request_id: RID }, error: null }, auth_user_id_by_email: { data: "u1", error: null } },
  });
  const { deps, tasks } = sendDeps(new Promise<boolean>(() => {})); // an email that never finishes
  assertEquals(await sendCode(db, { email: "a@b.co", purpose: "login" }, IP, deps), { status: 200, body: { sent: true, request_id: RID } });
  assertEquals(tasks.length, 1, "the email is sent in the background");
});

Deno.test("send-otp log-in code: a refused limit answers the same with or without an account, before any lookup", async () => {
  for (const userId of ["u1", null]) {
    const { db, rpcNames } = fakeDb({
      rpc: { issue_code: { data: { refused: "minute" }, error: null }, auth_user_id_by_email: { data: userId, error: null } },
    });
    assertEquals(await sendCode(db, { email: "a@b.co", purpose: "login" }, IP, sendDeps().deps), {
      status: 429,
      body: { error: "Please wait a minute before asking for another code." },
    });
    assertEquals(rpcNames(), ["issue_code"]);
  }
});

Deno.test("send-otp log-in code: an email that fails in the background is forgotten and reported", async () => {
  const { db, calls } = fakeDb({
    rpc: { issue_code: { data: { id: "r9", request_id: RID }, error: null }, auth_user_id_by_email: { data: "u1", error: null } },
  });
  const { deps, tasks, reported } = sendDeps(Promise.resolve(false));
  assertEquals(await sendCode(db, { email: "a@b.co", purpose: "login" }, IP, deps), { status: 200, body: { sent: true, request_id: RID } });
  await Promise.all(tasks);
  assert(calls.some((c) => c[0] === "delete") && calls.some((c) => c[0] === "eq" && c[1] === "id" && c[2] === "r9"));
  assertEquals(reported.length, 1);
});

Deno.test("send-otp log-in code: a failed account lookup is a plain 500, the same for every email", async () => {
  const { db, calls } = fakeDb({
    rpc: { issue_code: { data: { id: "r1", request_id: RID }, error: null }, auth_user_id_by_email: { data: null, error: { message: "x" } } },
  });
  const { deps, sent, reported } = sendDeps();
  assertEquals(await sendCode(db, { email: "a@b.co", purpose: "login" }, IP, deps), {
    status: 500,
    body: { error: "Something went wrong. Please try again." },
  });
  assertEquals(sent, []);
  assert(calls.some((c) => c[0] === "delete"));
  assertEquals(reported.length, 1);
});

Deno.test("send-otp: a staff alert from the limits is reported, and the code still goes", async () => {
  const { db } = fakeDb({
    rpc: {
      issue_code: { data: { id: "r1", request_id: RID, alert: "email" }, error: null },
      auth_user_id_by_email: { data: "u1", error: null },
    },
  });
  const { deps, reported } = sendDeps();
  assertEquals(await sendCode(db, { email: "a@b.co", purpose: "login" }, IP, deps), {
    status: 200,
    body: { sent: true, request_id: RID },
  });
  assertEquals(reported.length, 1);
});

Deno.test("send-otp log-in code: the email says it is a log-in code", () => {
  assertEquals(CODE_EMAILS.login.title, "Your Mahi log-in code");
  assertEquals(CODE_EMAILS.signup.title, "Confirm your Mahi account");
});

// ── login-with-code ───────────────────────────────────────────────────────────────────────────

async function logIn(opts: {
  code?: string;
  userId?: string | null;
  bannedUntil?: string;
  generateLink?: Answer;
  tryLimit?: boolean;
  profileBan?: Answer;
}) {
  const row = { id: "l1", code_hash: await sha256("123456"), attempts: 0 };
  const fake = fakeDb({
    rpc: {
      take_rate_slot: { data: true, error: null },
      take_code_try: { data: opts.tryLimit ?? true, error: null },
      auth_user_id_by_email: { data: opts.userId === undefined ? "u1" : opts.userId, error: null },
    },
    rows: [
      { data: [row], error: null },
      { data: [{ id: "l1" }], error: null },
      opts.profileBan ?? { data: { is_banned: false }, error: null },
    ],
    getUserById: { data: { user: { id: opts.userId ?? "u1", banned_until: opts.bannedUntil } }, error: null },
    generateLink: opts.generateLink ?? token(opts.userId ?? "u1"),
  });
  const r = reports();
  const reply = await logInWithCode(
    fake.db,
    { email: "A@b.co", code: opts.code ?? "123456", request_id: RID },
    IP,
    now,
    r.report,
  );
  return { reply, ...fake, reported: r.seen };
}

const GENERIC = { status: 400, body: { error: LOG_IN_FAILED } };

Deno.test("login-with-code: the right log-in code for an account answers a one-time sign-in token", async () => {
  const { reply, calls, rpcNames, named } = await logIn({});
  assertEquals(reply, { status: 200, body: { token_hash: "hashed-token-1" } });
  assertEquals(rpcNames(), ["take_rate_slot", "take_code_try", "auth_user_id_by_email"]);
  const [slot, tryCount] = calls.filter((c) => c[0] === "rpc").map((c) => c[2] as Record<string, unknown>);
  assertEquals(slot.p_action, "login-with-code");
  assertEquals(tryCount, { p_email: "a@b.co", p_purpose: "login", p_key: IP });
  assert(calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "login"), "only a log-in code signs in");
  assert(calls.some((c) => c[0] === "eq" && c[1] === "request_id" && c[2] === RID), "only the code of this request");
  assert(!calls.some((c) => c[0] === "eq" && c[1] === "purpose" && c[2] === "signup"), "never a sign-up code");
  assertEquals(named("generateLink"), [["generateLink", { type: "magiclink", email: "a@b.co" }]]);
});

Deno.test("login-with-code: wrong code, no account, banned account and bad input all get the one generic answer", async () => {
  assertEquals(LOG_IN_FAILED, INVALID_CODE);
  const wrong = await logIn({ code: "999999" });
  const noAccount = await logIn({ userId: null });
  const banned = await logIn({ bannedUntil: "2027-01-01T00:00:00Z" });
  const unreadableBan = await logIn({ bannedUntil: "not a date" });
  for (const [name, r] of Object.entries({ wrong, noAccount, banned, unreadableBan })) {
    assertEquals(r.reply, GENERIC, name);
    assertEquals(r.named("generateLink"), [], `${name}: no token made`);
  }
  for (const body of [{ email: "nope", code: "123456" }, { email: "a@b.co", code: "12345" }, { email: "a@b.co" }]) {
    const { db, calls } = fakeDb();
    assertEquals(await logInWithCode(db, body, IP, now, () => {}), GENERIC, JSON.stringify(body));
    assertEquals(calls, [], "nothing counted for input that can't be a code");
  }
});

Deno.test("login-with-code: no request id, or one that isn't an id, is the generic answer before anything is counted", async () => {
  for (const request_id of [undefined, null, "", "r1", 7, RID + "x"]) {
    const { db, calls } = fakeDb({ rpc: LIMITS_OK });
    const body = { email: "a@b.co", code: "123456", request_id };
    assertEquals(await logInWithCode(db, body, IP, now, () => {}), GENERIC, String(request_id));
    assertEquals(calls, [], "nothing counted or looked up");
  }
});

Deno.test("login-with-code: a ban on the profile (how staff ban) gets the one generic answer", async () => {
  const banned = await logIn({ profileBan: { data: { is_banned: true }, error: null } });
  assertEquals(banned.reply, GENERIC);
  assertEquals(banned.named("generateLink"), []);
  assert(banned.calls.some((c) => c[0] === "from" && c[1] === "profiles"));
  const unreadable = await logIn({ profileBan: { data: null, error: { message: "down" } } });
  assertEquals(unreadable.reply.status, 500, "a ban that can't be read never lets anyone in");
  assertEquals(unreadable.named("generateLink"), []);
  const noProfile = await logIn({ profileBan: { data: null, error: null } });
  assertEquals(noProfile.reply.status, 200, "an account still setting up its profile can log in");
});

Deno.test("login-with-code: a ban that has ended does not stop a log-in", async () => {
  const { reply } = await logIn({ bannedUntil: "2026-12-01T00:00:00Z" });
  assertEquals(reply, { status: 200, body: { token_hash: "hashed-token-1" } });
});

Deno.test("login-with-code: out of tries is refused before the code is looked at, account or not", async () => {
  for (const userId of ["u1", null]) {
    const { reply, calls } = await logIn({ userId, tryLimit: false });
    assertEquals(reply, { status: 429, body: { error: TOO_MANY_TRIES } });
    assert(!calls.some((c) => c[0] === "from"));
  }
});

Deno.test("login-with-code: no token made (or one naming another account) is a reported 500, never a token", async () => {
  for (const generateLink of [{ data: null, error: { status: 500 } }, token("someone-else")]) {
    const { reply, reported } = await logIn({ generateLink });
    assertEquals(reply, { status: 500, body: { error: "Something went wrong. Please try again." } });
    assertEquals(reported.length, 1);
  }
});

Deno.test("the app trades the token with verifyOtp type 'email'", () => {
  assertEquals(TOKEN_TYPE, "email");
});

Deno.test("background work: handed to the runtime to finish, and a failure never escapes", async () => {
  const handed: Promise<unknown>[] = [];
  const g = globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } };
  g.EdgeRuntime = { waitUntil: (p) => handed.push(p) };
  try {
    inBackground(Promise.reject(new Error("boom")));
    assertEquals(handed.length, 1);
    await handed[0];
  } finally {
    delete g.EdgeRuntime;
  }
});

// Review 2026-12-13 (M3): check-email told anyone whether an email has an account. It is gone;
// complete-signup's 409 "email_exists" tells the person signing up, after their code is checked.
Deno.test("no server function answers whether an email has an account", async () => {
  const gone = await Deno.stat(new URL("../check-email/index.ts", import.meta.url)).then(() => false, () => true);
  assert(gone, "check-email must not come back");
});
