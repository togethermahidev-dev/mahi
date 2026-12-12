// deno test supabase/functions/send-push/categories_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { categoryFor } from "./categories.ts";

Deno.test("a tag, its reminders and the feed-lock pushes get the answer buttons", () => {
  for (const kind of ["tag", "tag_reminder", "feed_locked", "feed_lock_warning"]) {
    assertEquals(categoryFor(kind), "mahi.answer", kind);
  }
});

Deno.test("a missed tag gets the post buttons", () => {
  assertEquals(categoryFor("tag_missed"), "mahi.post");
});

Deno.test("pushes about a person get the profile buttons", () => {
  for (
    const kind of [
      "follow",
      "follow_request",
      "follow_accepted",
      "invite_joined",
      "tag_answered",
      "tag_invite",
      "tag_invite_accepted",
      "like",
      "comment",
      "message",
    ]
  ) {
    assertEquals(categoryFor(kind), "mahi.person", kind);
  }
});

Deno.test("staff and account pushes, and anything unknown, get no buttons", () => {
  for (const kind of ["warning", "suspension", "ban", "phone", "streak_lost", "", "new_kind"]) {
    assertEquals(categoryFor(kind), undefined, kind);
  }
});
