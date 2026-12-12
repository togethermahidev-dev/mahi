// deno test supabase/functions/_shared/problems_test.ts
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { describe, problemText, reportProblem, scrubText, useProblemSender } from "./problems.ts";

const URL = "https://hooks.slack.com/services/T0/B0/test";

function capture(url: string | undefined = URL) {
  const sent: string[] = [];
  let now = 1_000_000;
  useProblemSender(async (_u, text) => {
    sent.push(text);
  }, () => now, () => url);
  return { sent, advance: (ms: number) => (now += ms) };
}

Deno.test("problems: the message names the function, the kind and a short cleaned message", () => {
  assertEquals(
    problemText("complete-signup", new TypeError("cannot read x"), 0),
    "Server function complete-signup failed.\n• Kind: TypeError\n• Message: cannot read x",
  );
});

Deno.test("problems: emails, tokens, keys and long codes never leave", () => {
  const out = scrubText(
    "for joe@mail.example token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl Bearer abc.def sk_live_123abc " +
      "ExponentPushToken[xyz] " + "a".repeat(40) + ' Key (email)=(x@y.co) DETAIL: row (1, "joe")',
  );
  for (const bad of ["joe@", "eyJ", "abc.def", "sk_live", "xyz", "aaaa", "x@y", "DETAIL"]) {
    assert(!out.includes(bad), `${bad} left in: ${out}`);
  }
});

Deno.test("problems: a domain or address left over is not a link, and nothing pings", () => {
  const text = problemText("fn", new Error("fetch https://api.example.com failed <!channel>"), 0);
  assertStringIncludes(text, "https[://]api[.]example[.]com");
  assertStringIncludes(text, "&lt;!channel&gt;");
});

Deno.test("problems: a long message is cut short; a thrown string or object still has a kind", () => {
  assertEquals(describe(new Error("x".repeat(30) + " " + "y ".repeat(300))).message.length, 200);
  assertEquals(describe("plain words").kind, "string");
  assertEquals(describe({ odd: true }), { kind: "object", message: "" });
});

Deno.test("problems: off without a Slack address", () => {
  const { sent } = capture("");
  reportProblem("fn", new Error("x"));
  assertEquals(sent.length, 0);
  const other = capture("https://evil.example/hook");
  reportProblem("fn", new Error("x"));
  assertEquals(other.sent.length, 0);
});

Deno.test("problems: at most 3 per function in 10 minutes, then the next says how many were held", () => {
  const { sent, advance } = capture();
  for (let i = 0; i < 5; i++) reportProblem("send-push", new Error(`e${i}`));
  reportProblem("send-otp", new Error("other"));
  assertEquals(sent.length, 4, "three from send-push, one from send-otp");
  advance(10 * 60_000);
  reportProblem("send-push", new Error("later"));
  assertEquals(sent.length, 5);
  assertStringIncludes(sent[4], "And 2 more from it since the last message.");
});

Deno.test("problems: at most 20 in all an hour", () => {
  const { sent } = capture();
  for (let i = 0; i < 30; i++) reportProblem(`fn-${i}`, new Error("x"));
  assertEquals(sent.length, 20);
});

Deno.test("problems: a sender that fails or throws never reaches the caller", async () => {
  useProblemSender(() => Promise.reject(new Error("slack down")), () => 1, () => URL);
  reportProblem("fn", new Error("x"));
  useProblemSender(() => {
    throw new Error("broken");
  }, () => 1, () => URL);
  reportProblem("fn", new Error("x"));
  await new Promise((r) => setTimeout(r, 0));
});
