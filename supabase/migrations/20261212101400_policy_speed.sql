-- Row rules read the caller once per query instead of once per row, and three foreign keys get
-- an index (the database's performance advice). What every rule allows is unchanged.
--   - auth.uid() becomes (select auth.uid()) in each rule that still called it per row; each is
--     otherwise exactly its latest definition (command, roles, using and with check).
--   - user_blocks' two read rules ("Users can read own blocks", "Blocked users can read blocks
--     targeting them", both for public) become one rule for public with the two conditions or-ed.
--   - user_reports keeps its two read rules: they are for different roles (public, authenticated).
--   - Indexes on follow_request_notices(target_id), invites(post_id), message_reactions(user_id).
-- Test: supabase/tests/policy_speed_test.sql
-- Undo: supabase/rollbacks/20261212101400_policy_speed.rollback.sql

-- user_blocks
alter policy "Users can delete own blocks" on public.user_blocks
  using ((select auth.uid()) = blocker_id);
alter policy "Users can insert own blocks" on public.user_blocks
  with check ((select auth.uid()) = blocker_id);
drop policy "Users can read own blocks" on public.user_blocks;
drop policy "Blocked users can read blocks targeting them" on public.user_blocks;
create policy "Users can read blocks they made or that target them" on public.user_blocks
  for select to public
  using ((select auth.uid()) = blocker_id or (select auth.uid()) = blocked_id);

-- profiles
alter policy "Users can insert own profile" on public.profiles
  with check ((select auth.uid()) = id);
alter policy "Users can update own profile" on public.profiles
  using ((select auth.uid()) = id);

-- user_reports
alter policy "Users can read own reports" on public.user_reports
  using ((select auth.uid()) = reporter_id);

-- comment_likes
alter policy comment_likes_delete on public.comment_likes
  using ((select auth.uid()) = user_id);
alter policy comment_likes_insert on public.comment_likes
  with check ((select auth.uid()) = user_id and public.comment_like_allowed(comment_id));

-- post_comments
alter policy comments_delete on public.post_comments
  using ((select auth.uid()) = user_id);
alter policy comments_select on public.post_comments
  using (public.is_staff()
         or (removed_at is null
             and (user_id = (select auth.uid()) or public.can_view_post_id(post_id))));

-- conversations, conversation_reads, messages
alter policy conversation_reads_select on public.conversation_reads
  using (user_id = (select auth.uid()));
alter policy conversations_select on public.conversations
  using ((select auth.uid()) = participant_one or (select auth.uid()) = participant_two);
alter policy messages_select on public.messages
  using (removed_at is null
         and exists (
           select 1 from public.conversations c
           where c.id = messages.conversation_id
             and (c.participant_one = (select auth.uid()) or c.participant_two = (select auth.uid()))));

-- identity_verifications
alter policy identity_verifications_select_own on public.identity_verifications
  using ((select auth.uid()) = user_id);

-- post_likes
alter policy likes_delete on public.post_likes
  using ((select auth.uid()) = user_id);
alter policy likes_insert on public.post_likes
  with check ((select auth.uid()) = user_id and public.can_view_post_id(post_id));

-- notifications
alter policy notifications_select_own on public.notifications
  using ((select auth.uid()) = user_id);
alter policy notifications_update_own on public.notifications
  using ((select auth.uid()) = user_id);

-- profile_private
alter policy profile_private_select_own on public.profile_private
  using (id = (select auth.uid()));

-- staff_users
alter policy staff_users_read_own on public.staff_users
  using (user_id = (select auth.uid()));

-- tag_challenges
alter policy tag_challenges_select_own on public.tag_challenges
  using ((select auth.uid()) = tagger_id or (select auth.uid()) = tagged_id);

-- user_sanctions
alter policy user_sanctions_read on public.user_sanctions
  using (user_id = (select auth.uid()) or public.is_staff());

-- Foreign keys without an index
create index if not exists follow_request_notices_target_idx
  on public.follow_request_notices (target_id);
create index if not exists invites_post_idx on public.invites (post_id);
create index if not exists message_reactions_user_idx on public.message_reactions (user_id);
