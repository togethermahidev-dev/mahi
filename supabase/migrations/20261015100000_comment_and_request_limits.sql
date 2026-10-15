-- Comments and message requests can't be used to spam someone (security review, 2026-10-15).
-- 1. Comments go through add_comment only, like every other write with rules: your own (from
--    auth.uid()), not banned, on a post you can see, 1 to 500 characters after trimming. A client id
--    makes a retry hand back the first comment instead of a second one. 10 a minute and 200 a day
--    each; a per-person lock while counting, so parallel calls can't slip past the limit. The direct
--    insert (grant and policy) closes in the same release; new rows must be 1 to 500 characters.
-- 2. notify_on_comment: one notice (and so one push) per commenter per post every 10 minutes.
--    Otherwise as live.
-- 3. A conversation opened as a request counts towards 20 new requests a day per sender
--    (start_conversation and share_post both open them). A chat with a friend, or one already
--    open between the two, doesn't count.
-- 4. check_can_send: a request is one message until it's answered, even if it was unsent or
--    declined (an unsent then re-sent request used to push again). Declining stays quiet: the
--    sender reads the same "waiting" as before. Otherwise as live.
-- Test: supabase/tests/comment_and_request_limits_test.sql
-- Undo: supabase/rollbacks/20261015100000_comment_and_request_limits.rollback.sql

-- 1. Comments.
alter table public.post_comments add column client_id uuid;
create unique index post_comments_client_id_key on public.post_comments (user_id, client_id)
  where client_id is not null;
alter table public.post_comments
  add constraint post_comments_content_length
  check (char_length(btrim(content)) between 1 and 500) not valid;

drop policy if exists comments_insert on public.post_comments;
revoke insert, update on public.post_comments from anon, authenticated;

create function public.add_comment(p_post_id uuid, p_client_id uuid, p_content text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_text text := btrim(coalesce(p_content, ''));
  v_comment public.post_comments;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_client_id is null then
    raise exception 'a comment needs a client id' using errcode = '22023';
  end if;
  if char_length(v_text) not between 1 and 500 then
    raise exception 'a comment is 1 to 500 characters' using errcode = '22023';
  end if;

  -- A retry: hand back the comment the first attempt made.
  select * into v_comment from public.post_comments
  where user_id = v_uid and client_id = p_client_id;
  if found then
    if v_comment.post_id <> p_post_id then
      raise exception 'that client id belongs to another comment' using errcode = '42501';
    end if;
  else
    if exists (select 1 from public.profiles where id = v_uid and is_banned)
       or not public.can_view_post_id(p_post_id) then
      raise exception 'you can''t comment on this post' using errcode = '42501';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('add_comment:' || v_uid::text, 0));
    if (select count(*) from public.post_comments
        where user_id = v_uid and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'too many comments, try again in a minute' using errcode = '22023';
    end if;
    if (select count(*) from public.post_comments
        where user_id = v_uid and created_at > now() - interval '1 day') >= 200 then
      raise exception 'too many comments today' using errcode = '22023';
    end if;

    insert into public.post_comments (post_id, user_id, content, client_id)
    values (p_post_id, v_uid, v_text, p_client_id)
    returning * into v_comment;
  end if;

  return jsonb_build_object(
    'id', v_comment.id,
    'post_id', v_comment.post_id,
    'user_id', v_comment.user_id,
    'content', v_comment.content,
    'created_at', v_comment.created_at,
    'profiles', (select jsonb_build_object('id', p.id, 'username', p.username,
                                           'display_name', p.display_name, 'avatar_url', p.avatar_url)
                 from public.profiles p where p.id = v_comment.user_id)
  );
end;
$$;

revoke execute on function public.add_comment(uuid, uuid, text) from public, anon;
grant execute on function public.add_comment(uuid, uuid, text) to authenticated;

-- 2. One comment notice per commenter per post every 10 minutes.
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
  if post_owner is not null and post_owner <> new.user_id
     and not exists (
       select 1 from public.notifications n
       where n.user_id = post_owner and n.actor_id = new.user_id and n.post_id = new.post_id
         and n.type = 'comment' and n.created_at > now() - interval '10 minutes'
     ) then
    insert into public.notifications (user_id, actor_id, type, post_id, comment_id)
    values (post_owner, new.user_id, 'comment', new.post_id, new.id);
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_on_comment() from public, anon, authenticated;

-- 3. 20 new message requests a day per sender.
create function public.limit_message_requests()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'requested'
     or exists (select 1 from public.conversations c
                where c.participant_one = new.participant_one
                  and c.participant_two = new.participant_two) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('message_request:' || new.initiated_by::text, 0));
  if (select count(*) from public.conversations c
      where c.initiated_by = new.initiated_by and c.status = 'requested'
        and c.created_at > now() - interval '1 day') >= 20 then
    raise exception 'too many message requests today' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.limit_message_requests() from public, anon, authenticated;

create trigger limit_message_requests
  before insert on public.conversations
  for each row execute function public.limit_message_requests();

-- 4. A request waits for an answer, unsent or declined.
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
      -- The request is one message until it's answered: an unsent one still counts, and a
      -- declined one reads the same (declining is quiet).
      if c.declined_at is not null
         or exists (select 1 from public.messages m
                    where m.conversation_id = c.id and m.sender_id = p_uid) then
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

notify pgrst, 'reload schema';
