-- Undo 20261015100000_comment_and_request_limits: comments are written straight into the table
-- again (the insert grant and policy as 20261008100000_security_hardening), add_comment, the length
-- check and the client id go; notify_on_comment as 20260411173241_create_notifications_system
-- (search path from 20261007150000); no daily cap on message requests; check_can_send as
-- 20261006190000_message_requests.
begin;

drop function if exists public.add_comment(uuid, uuid, text);
alter table public.post_comments drop constraint if exists post_comments_content_length;
drop index if exists public.post_comments_client_id_key;
alter table public.post_comments drop column if exists client_id;
grant insert on public.post_comments to authenticated;
drop policy if exists comments_insert on public.post_comments;
create policy comments_insert on public.post_comments
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and not exists (select 1 from public.profiles where id = auth.uid() and is_banned)
    and public.can_view_post_id(post_id)
  );

create or replace function public.notify_on_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  post_owner uuid;
begin
  select user_id into post_owner from public.posts where id = new.post_id;
  if post_owner is not null and post_owner <> new.user_id then
    insert into public.notifications (user_id, actor_id, type, post_id, comment_id)
    values (post_owner, new.user_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists limit_message_requests on public.conversations;
drop function if exists public.limit_message_requests();

create or replace function public.check_can_send(p_conversation_id uuid, p_uid uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.conversations;
  v_other uuid;
begin
  select * into c from public.conversations
  where id = p_conversation_id and (participant_one = p_uid or participant_two = p_uid)
  for update;
  if not found then
    raise exception 'not your conversation' using errcode = '42501';
  end if;
  v_other := case when c.participant_one = p_uid then c.participant_two else c.participant_one end;

  if c.status = 'blocked'
     or exists (select 1 from public.user_blocks b
                where (b.blocker_id = p_uid and b.blocked_id = v_other)
                   or (b.blocker_id = v_other and b.blocked_id = p_uid))
     or exists (select 1 from public.profiles p where p.id in (p_uid, v_other) and p.is_banned) then
    raise exception 'this conversation is closed' using errcode = '42501';
  end if;

  if c.status = 'requested' then
    if public.are_friends(p_uid, v_other) then
      update public.conversations set status = 'active', declined_at = null where id = c.id;
    elsif c.initiated_by = p_uid then
      -- The request is one message: the first is fine, the rest wait for an answer.
      if exists (select 1 from public.messages m
                 where m.conversation_id = c.id and m.sender_id = p_uid and m.unsent_at is null) then
        raise exception 'waiting for them to accept' using errcode = '42501';
      end if;
    else
      raise exception 'accept the request first' using errcode = '42501';
    end if;
  end if;
  return v_other;
end;
$$;

revoke execute on function public.check_can_send(uuid, uuid) from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20261015100000';

notify pgrst, 'reload schema';

commit;
