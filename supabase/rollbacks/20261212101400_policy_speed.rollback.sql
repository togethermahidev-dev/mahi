-- Undo 20261212101400_policy_speed: every rule back to its earlier text (auth.uid() per row),
-- user_blocks' two read rules back in place of the merged one, and the three indexes dropped.
begin;

alter policy "Users can delete own blocks" on public.user_blocks
  using (auth.uid() = blocker_id);
alter policy "Users can insert own blocks" on public.user_blocks
  with check (auth.uid() = blocker_id);
drop policy "Users can read blocks they made or that target them" on public.user_blocks;
create policy "Users can read own blocks" on public.user_blocks
  for select to public using (auth.uid() = blocker_id);
create policy "Blocked users can read blocks targeting them" on public.user_blocks
  for select to public using (auth.uid() = blocked_id);

alter policy "Users can insert own profile" on public.profiles
  with check (auth.uid() = id);
alter policy "Users can update own profile" on public.profiles
  using (auth.uid() = id);

alter policy "Users can read own reports" on public.user_reports
  using (auth.uid() = reporter_id);

alter policy comment_likes_delete on public.comment_likes
  using (auth.uid() = user_id);
alter policy comment_likes_insert on public.comment_likes
  with check (auth.uid() = user_id and public.comment_like_allowed(comment_id));

alter policy comments_delete on public.post_comments
  using (auth.uid() = user_id);
alter policy comments_select on public.post_comments
  using (public.is_staff()
         or (removed_at is null and (user_id = auth.uid() or public.can_view_post_id(post_id))));

alter policy conversation_reads_select on public.conversation_reads
  using (user_id = auth.uid());
alter policy conversations_select on public.conversations
  using (auth.uid() = participant_one or auth.uid() = participant_two);
alter policy messages_select on public.messages
  using (removed_at is null
         and exists (
           select 1 from public.conversations c
           where c.id = messages.conversation_id
             and (c.participant_one = auth.uid() or c.participant_two = auth.uid())));

alter policy identity_verifications_select_own on public.identity_verifications
  using (auth.uid() = user_id);

alter policy likes_delete on public.post_likes
  using (auth.uid() = user_id);
alter policy likes_insert on public.post_likes
  with check (auth.uid() = user_id and public.can_view_post_id(post_id));

alter policy notifications_select_own on public.notifications
  using (auth.uid() = user_id);
alter policy notifications_update_own on public.notifications
  using (auth.uid() = user_id);

alter policy profile_private_select_own on public.profile_private
  using (id = auth.uid());

alter policy staff_users_read_own on public.staff_users
  using (user_id = auth.uid());

alter policy tag_challenges_select_own on public.tag_challenges
  using (auth.uid() = tagger_id or auth.uid() = tagged_id);

alter policy user_sanctions_read on public.user_sanctions
  using (user_id = auth.uid() or public.is_staff());

drop index if exists public.follow_request_notices_target_idx;
drop index if exists public.invites_post_idx;
drop index if exists public.message_reactions_user_idx;

delete from supabase_migrations.schema_migrations where version = '20261212101400';

notify pgrst, 'reload schema';
commit;
