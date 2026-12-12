-- Undo 20261212100500_staff_undo_only_real: the four undo actions run on anything that exists
-- again, and a moderator can undo an automatic-check block (the 20261006100000 / 20261006150000
-- bodies).
begin;

create or replace function public.staff_unhide_post(p_post_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null
  where id = p_post_id;
  if not found then
    raise exception 'that post does not exist' using errcode = '22023';
  end if;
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
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  update public.post_comments set removed_at = null, removed_by = null, removed_reason = null
  where id = p_comment_id;
  if not found then
    raise exception 'that comment does not exist' using errcode = '22023';
  end if;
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
begin
  perform public.require_staff();
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  update public.messages set removed_at = null, removed_by = null, removed_reason = null
  where id = p_message_id;
  if not found then
    raise exception 'that message does not exist' using errcode = '22023';
  end if;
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
begin
  perform public.require_staff(true);
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is needed' using errcode = '22023';
  end if;
  update public.profiles set is_banned = false where id = p_user_id;
  if not found then
    raise exception 'that person does not exist' using errcode = '22023';
  end if;
  update public.user_sanctions set lifted_at = now(), lifted_by = auth.uid()
  where user_id = p_user_id and kind in ('suspension', 'ban') and lifted_at is null;
  perform public.log_moderation_action('unban_user', 'user', p_user_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

delete from supabase_migrations.schema_migrations where version = '20261212100500';

commit;
