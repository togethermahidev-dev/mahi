// deno test supabase/functions/_shared/accountDeletion_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { BANNED_MESSAGE, deletionRefusal } from "./accountDeletion.ts";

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
