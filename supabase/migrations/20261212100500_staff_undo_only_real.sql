-- Staff can undo only what was actually done (security review 2026-12-12, finding S-111).
-- Before: staff_unhide_post, staff_restore_comment, staff_restore_message (20261006100000 and
-- 20261006150000) ran on anything that existed, so an "undo" of something never hidden was written
-- to the audit log, and any moderator could undo a block made by the automatic content check.
-- staff_unban_user ran on people who weren't banned.
-- After: each refuses with 55000 (shown by the staff portal as a sentence) unless the post is
-- hidden, the comment or message removed, or the person banned/suspended; nothing is changed or
-- logged then. A post or comment hidden by the automatic check (hidden_by / removed_by empty) can be
-- brought back only by an admin (staff_users.role = 'admin'); anything a staff member hid any staff
-- member can undo, as before. Every other part of each function is as before; require_staff still
-- asks for the second sign-in step (20261015110000).
-- Test: supabase/tests/staff_undo_only_real_test.sql
-- Undo: supabase/rollbacks/20261212100500_staff_undo_only_real.rollback.sql

create or replace function public.staff_unhide_post(p_post_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.posts;
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  select * into v_post from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'that post does not exist' using errcode = '22023';
  end if;
  if v_post.hidden_at is null then
    raise exception 'that post is not hidden' using errcode = '55000';
  end if;
  if v_post.hidden_by is null then
    perform public.require_staff(true);
  end if;
  update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null
  where id = p_post_id;
  perform public.log_moderation_action('unhide_post', 'post', p_post_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

create or replace function public.staff_restore_comment(p_comment_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment public.post_comments;
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  select * into v_comment from public.post_comments where id = p_comment_id for update;
  if not found then
    raise exception 'that comment does not exist' using errcode = '22023';
  end if;
  if v_comment.removed_at is null then
    raise exception 'that comment is not removed' using errcode = '55000';
  end if;
  if v_comment.removed_by is null then
    perform public.require_staff(true);
  end if;
  update public.post_comments set removed_at = null, removed_by = null, removed_reason = null
  where id = p_comment_id;
  perform public.log_moderation_action('restore_comment', 'comment', p_comment_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

create or replace function public.staff_restore_message(p_message_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message public.messages;
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  select * into v_message from public.messages where id = p_message_id for update;
  if not found then
    raise exception 'that message does not exist' using errcode = '22023';
  end if;
  if v_message.removed_at is null then
    raise exception 'that message is not removed' using errcode = '55000';
  end if;
  if v_message.removed_by is null then
    perform public.require_staff(true);
  end if;
  update public.messages set removed_at = null, removed_by = null, removed_reason = null
  where id = p_message_id;
  perform public.log_moderation_action('restore_message', 'message', p_message_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

create or replace function public.staff_unban_user(p_user_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_banned boolean;
begin
  perform public.require_staff(true);
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  select is_banned into v_banned from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'that person does not exist' using errcode = '22023';
  end if;
  if not v_banned and not exists (
    select 1 from public.user_sanctions
    where user_id = p_user_id and kind in ('suspension', 'ban') and lifted_at is null
  ) then
    raise exception 'that person is not banned or suspended' using errcode = '55000';
  end if;
  update public.profiles set is_banned = false where id = p_user_id;
  update public.user_sanctions set lifted_at = now(), lifted_by = auth.uid()
  where user_id = p_user_id and kind in ('suspension', 'ban') and lifted_at is null;
  perform public.log_moderation_action('unban_user', 'user', p_user_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

revoke execute on function
  public.staff_unhide_post(uuid, text),
  public.staff_restore_comment(uuid, text),
  public.staff_restore_message(uuid, text),
  public.staff_unban_user(uuid, text)
from public, anon;
grant execute on function
  public.staff_unhide_post(uuid, text),
  public.staff_restore_comment(uuid, text),
  public.staff_restore_message(uuid, text),
  public.staff_unban_user(uuid, text)
to authenticated;

notify pgrst, 'reload schema';
