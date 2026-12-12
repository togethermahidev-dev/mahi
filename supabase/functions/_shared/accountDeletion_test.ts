// deno test supabase/functions/_shared/accountDeletion_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import {
  authorizeDeletion,
  BANNED_MESSAGE,
  deletionRefusal,
  type DeletionSteps,
  eraseAnalytics,
  POSTHOG_PROJECT_ID,
  REAUTH_REQUIRED,
  runDeletion,
} from "./accountDeletion.ts";

function fakeDb(result: { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const db = {
    rpc: (fn: string, args: unknown) => {
      calls.push([fn, args]);
      return Promise.resolve(result);
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

Deno.test("deleting an account: allowed when the database says so", async () => {
  const { db, calls } = fakeDb({ data: true, error: null });
  assertEquals(await deletionRefusal(db, "u1"), null);
  assertEquals(calls, [["can_delete_account", { p_user: "u1" }]]);
});

Deno.test("deleting an account: a banned or suspended person is refused (403), so a ban can't be escaped", async () => {
  const { db } = fakeDb({ data: false, error: null });
  const res = await deletionRefusal(db, "u1");
  assert(res instanceof Response);
  assertEquals(res.status, 403);
  assertEquals(await res.json(), { error: BANNED_MESSAGE, code: "banned" });
});

Deno.test("deleting an account: refused when the check can't be made (fails closed)", async () => {
  for (const result of [{ data: null, error: { message: "boom" } }, { data: null, error: null }]) {
    const res = await deletionRefusal(fakeDb(result).db, "u1");
    assert(res instanceof Response);
    assertEquals(res.status, 500);
  }
});

// The steps of delete-account, in the order they ran. A ban can land at any moment, so nothing
// that can't be undone (photos, Apple's access, analytics) may happen before the account is gone.
function fakeSteps(opts: {
  refusals?: (Response | null)[];
  deleteOk?: boolean;
  removeOk?: boolean[];
  appleToken?: string | null | "failed";
}) {
  const order: string[] = [];
  const refusals = [...(opts.refusals ?? [null])];
  const removeOk = [...(opts.removeOk ?? [true])];
  const steps: DeletionSteps = {
    refusal: () => {
      order.push("refusal");
      return Promise.resolve(refusals.shift() ?? null);
    },
    readAppleToken: () => {
      order.push("readAppleToken");
      return Promise.resolve(opts.appleToken === undefined ? null : opts.appleToken);
    },
    deleteUser: () => {
      order.push("deleteUser");
      return Promise.resolve(opts.deleteOk ?? true);
    },
    removeFiles: () => {
      order.push("removeFiles");
      const ok = removeOk.shift();
      return ok === undefined ? Promise.reject(new Error("storage down")) : Promise.resolve(ok);
    },
    revokeApple: (token) => {
      order.push(`revokeApple:${token}`);
      return Promise.resolve(token ? "revoked" : "skip");
    },
    eraseAnalytics: () => {
      order.push("eraseAnalytics");
      return Promise.resolve("erased" as const);
    },
  };
  return { steps, order };
}

const banned = () => new Response(JSON.stringify({ error: BANNED_MESSAGE, code: "banned" }), { status: 403 });

Deno.test("deleting an account: the account goes first, then photos, Apple and analytics", async () => {
  const { steps, order } = fakeSteps({ appleToken: "rt" });
  const res = await runDeletion(steps);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { deleted: true, apple: "revoked", analytics: "erased" });
  assertEquals(order, ["refusal", "readAppleToken", "deleteUser", "removeFiles", "revokeApple:rt", "eraseAnalytics"]);
});

Deno.test("deleting an account: banned before the start, nothing is touched", async () => {
  const { steps, order } = fakeSteps({ refusals: [banned()] });
  const res = await runDeletion(steps);
  assertEquals(res.status, 403);
  assertEquals(order, ["refusal"]);
});

Deno.test("deleting an account: a ban landing after the check stops it with every photo still there (403 banned)", async () => {
  // The database's backstop refuses the delete; asking again shows why.
  const { steps, order } = fakeSteps({ refusals: [null, banned()], deleteOk: false, appleToken: "rt" });
  const res = await runDeletion(steps);
  assertEquals(res.status, 403);
  assertEquals((await res.json()).code, "banned");
  assertEquals(order, ["refusal", "readAppleToken", "deleteUser", "refusal"]);
});

Deno.test("deleting an account: a failed delete without a ban changes nothing, so the app can try again", async () => {
  const { steps, order } = fakeSteps({ refusals: [null, null], deleteOk: false });
  const res = await runDeletion(steps);
  assertEquals(res.status, 500);
  assertEquals(order, ["refusal", "readAppleToken", "deleteUser", "refusal"]);
});

Deno.test("deleting an account: photos that won't go are tried again, and the account stays deleted", async () => {
  const { steps, order } = fakeSteps({ removeOk: [false, false] }); // then the third throws
  const res = await runDeletion(steps);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).deleted, true);
  assertEquals(order.filter((s) => s === "removeFiles").length, 3);
});

Deno.test("deleting an account: Apple's token can't be read, the account still goes and it says failed", async () => {
  const { steps, order } = fakeSteps({ appleToken: "failed" });
  const res = await runDeletion(steps);
  assertEquals((await res.json()).apple, "failed");
  assert(!order.some((s) => s.startsWith("revokeApple")));
});

function fakeFetch(status: number, body: unknown, calls: unknown[][] = []) {
  const f = (url: string | URL | Request, init?: RequestInit) => {
    calls.push([String(url), init]);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return f as typeof fetch;
}

Deno.test("analytics: the person and their events are deleted in the EU project", async () => {
  const calls: unknown[][] = [];
  const result = await eraseAnalytics("u1", "phx_key", fakeFetch(202, { persons_found: 1, deletion_errors: [] }, calls));
  assertEquals(result, "erased");
  const [url, init] = calls[0] as [string, RequestInit];
  assertEquals(url, `https://eu.posthog.com/api/projects/${POSTHOG_PROJECT_ID}/persons/bulk_delete/`);
  assertEquals(POSTHOG_PROJECT_ID, "130791");
  assertEquals(init.method, "POST");
  assertEquals((init.headers as Record<string, string>).Authorization, "Bearer phx_key");
  assertEquals(JSON.parse(init.body as string), { distinct_ids: ["u1"], delete_events: true, delete_recordings: true });
});

Deno.test("analytics: no key, a refusal, listed errors or no connection never pass as erased", async () => {
  assertEquals(await eraseAnalytics("u1", undefined, fakeFetch(202, {})), "not_configured");
  assertEquals(await eraseAnalytics("u1", "", fakeFetch(202, {})), "not_configured");
  assertEquals(await eraseAnalytics("u1", "k", fakeFetch(403, { detail: "no" })), "failed");
  assertEquals(await eraseAnalytics("u1", "k", fakeFetch(202, { deletion_errors: [{ id: "u1" }] })), "failed");
  const offline = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  assertEquals(await eraseAnalytics("u1", "k", offline), "failed");
});

// ---- A recent sign-in (S-044) ----
// A stolen token or an unlocked phone must not be enough to delete an account for good: the
// token must come from a sign-in (password, or Apple/Google again) in the last 5 minutes. A
// refreshed token keeps its sign-in time in `amr`, so a background refresh doesn't count.
function tokenWith(claims: Record<string, unknown>): string {
  const part = (o: unknown) =>
    btoa(JSON.stringify(o)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}.signature`;
}

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const nowS = NOW / 1000;
const signedInAt = (secondsAgo: number) =>
  tokenWith({ sub: "u1", iat: nowS - secondsAgo, amr: [{ method: "password", timestamp: nowS - secondsAgo }] });
const knownUser = (token: string) =>
  Promise.resolve(token ? { userId: "u1" as string | null, failed: false } : { userId: null, failed: true });

Deno.test("deleting an account: no token is refused (401)", async () => {
  const res = await authorizeDeletion(null, knownUser, NOW);
  assert(res instanceof Response);
  assertEquals(res.status, 401);
});

Deno.test("deleting an account: a token the auth server doesn't know (a stranger) is refused (401)", async () => {
  const res = await authorizeDeletion(signedInAt(10), () => Promise.resolve({ userId: null, failed: true }), NOW);
  assert(res instanceof Response);
  assertEquals(res.status, 401);
});

Deno.test("deleting an account: a sign-in older than 5 minutes is refused (403 reauth_required)", async () => {
  const res = await authorizeDeletion(signedInAt(6 * 60), knownUser, NOW);
  assert(res instanceof Response);
  assertEquals(res.status, 403);
  assertEquals((await res.json()).code, REAUTH_REQUIRED);
});

Deno.test("deleting an account: a refreshed token (new iat, old sign-in) is refused", async () => {
  const token = tokenWith({ sub: "u1", iat: nowS - 5, amr: [{ method: "password", timestamp: nowS - 3600 }] });
  const res = await authorizeDeletion(token, knownUser, NOW);
  assert(res instanceof Response);
  assertEquals((await res.json()).code, REAUTH_REQUIRED);
});

Deno.test("deleting an account: an old token whose sign-in looks recent is refused", async () => {
  const token = tokenWith({ sub: "u1", iat: nowS - 3600, amr: [{ method: "password", timestamp: nowS - 5 }] });
  const res = await authorizeDeletion(token, knownUser, NOW);
  assert(res instanceof Response);
  assertEquals((await res.json()).code, REAUTH_REQUIRED);
});

Deno.test("deleting an account: a token with no sign-in time is refused (fails closed)", async () => {
  for (const claims of [{ sub: "u1", iat: nowS }, { sub: "u1", iat: nowS, amr: [] }, { sub: "u1", amr: "x" }]) {
    const res = await authorizeDeletion(tokenWith(claims), knownUser, NOW);
    assert(res instanceof Response);
    assertEquals(res.status, 403);
  }
  const garbled = await authorizeDeletion("not-a-token", knownUser, NOW);
  assert(garbled instanceof Response);
  assertEquals(garbled.status, 403);
});

Deno.test("deleting an account: a sign-in in the last 5 minutes goes ahead", async () => {
  assertEquals(await authorizeDeletion(signedInAt(60), knownUser, NOW), { userId: "u1" });
  const apple = tokenWith({
    sub: "u1",
    iat: nowS - 30,
    amr: [{ method: "password", timestamp: nowS - 9999 }, { method: "oauth", timestamp: nowS - 30 }],
  });
  assertEquals(await authorizeDeletion(apple, knownUser, NOW), { userId: "u1" });
});
