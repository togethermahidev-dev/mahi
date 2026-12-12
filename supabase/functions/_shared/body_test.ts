// deno test supabase/functions/_shared/body_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { MAX_BODY_BYTES, readBodyBytes, readJsonBody } from "./body.ts";

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("http://x", { method: "POST", body, headers });

// A body that never says its length up front and keeps coming.
function endless(chunk = 1024) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      sent += chunk;
      c.enqueue(new Uint8Array(chunk));
    },
    cancel() {},
  });
}

Deno.test("json body: read as an object", async () => {
  assertEquals(await readJsonBody(post(JSON.stringify({ email: "a@b.co" }))), { email: "a@b.co" });
});

Deno.test("json body: missing, broken or not an object reads as empty (each function then says what's missing)", async () => {
  assertEquals(await readJsonBody(post(null)), {});
  assertEquals(await readJsonBody(post("{not json")), {});
  assertEquals(await readJsonBody(post("[1,2]")), {});
  assertEquals(await readJsonBody(post("null")), {});
});

Deno.test("json body: over the cap is refused with 413 before it is parsed", async () => {
  const big = JSON.stringify({ email: "a".repeat(MAX_BODY_BYTES) });
  const res = await readJsonBody(post(big));
  assert(res instanceof Response);
  assertEquals(res.status, 413);
});

Deno.test("body: a declared length over the cap is refused without reading", async () => {
  const req = post(endless(), { "content-length": String(MAX_BODY_BYTES + 1) });
  const res = await readBodyBytes(req, MAX_BODY_BYTES);
  assert(res instanceof Response);
  assertEquals(res.status, 413);
});

Deno.test("body: a stream with no length stops being read once it passes the cap", async () => {
  const res = await readBodyBytes(post(endless()), 4096);
  assert(res instanceof Response);
  assertEquals(res.status, 413);
});

Deno.test("body: the raw bytes come back unchanged under the cap (for signature checks)", async () => {
  const bytes = new TextEncoder().encode('{"a": 1}');
  const res = await readBodyBytes(post(bytes), 4096);
  assert(res instanceof Uint8Array);
  assertEquals(res, bytes);
});

Deno.test("body: exactly the cap is allowed", async () => {
  const res = await readBodyBytes(post(new Uint8Array(4096)), 4096);
  assert(res instanceof Uint8Array);
  assertEquals(res.length, 4096);
});
