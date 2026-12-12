-- Undo 20261212100700_automatic_check_marker: "taken down by the automatic check" is read from an
-- empty hidden_by / removed_by again (the 20261212100500 undo actions and the 20261006100000
-- automatic check), and the two mark columns are dropped.
begin;

create or replace function public.complete_moderation_scan(
  p_scan_id bigint,
  p_status text,
  p_decision text default null,
  p_labels text[] default null,
  p_scores jsonb default null,
  p_provider text default null,
  p_error text default null,
  p_reason text default 'other'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.moderation_scans;
  v_report uuid;
  v_note text;
begin
  update public.moderation_scans
  set status = case when p_status = 'error' and attempts < 3 then 'pending' else p_status end,
      decision = p_decision, labels = p_labels, scores = p_scores, provider = p_provider,
      error = p_error, done_at = case when p_status = 'error' and attempts < 3 then null else now() end
  where id = p_scan_id
  returning * into s;
  if not found or p_status <> 'done' or coalesce(p_decision, '') not in ('flag', 'block') then
    return;
  end if;
  -- Gone already (deleted by its author): nothing to report.
  if (s.target_type = 'post' and not exists (select 1 from public.posts where id = s.target_id))
     or (s.target_type = 'comment' and not exists (select 1 from public.post_comments where id = s.target_id)) then
    return;
  end if;

  insert into public.user_reports (reporter_id, source, reason, description, ai_labels, ai_scores,
                                   reported_post_id, reported_comment_id)
  values (null, 'ai',
          case when p_reason in ('spam', 'harassment', 'hate_speech', 'sexual_content', 'violence',
                                 'self_harm', 'scam', 'impersonation', 'underage',
                                 'inappropriate_content', 'other') then p_reason else 'other' end,
          'Flagged by the automatic check (' || p_decision || '): '
            || coalesce(array_to_string(p_labels, ', '), ''),
          p_labels, p_scores,
          case when s.target_type = 'post' then s.target_id end,
          case when s.target_type = 'comment' then s.target_id end)
  on conflict do nothing
  returning id into v_report;

  if p_decision = 'block' and (select ai_auto_hide from public.app_config) then
    v_note := 'Hidden by the automatic check: ' || coalesce(array_to_string(p_labels, ', '), '');
    if s.target_type = 'post' then
      update public.posts set hidden_at = now(), hidden_reason = v_note
      where id = s.target_id and hidden_at is null;
      perform public.log_moderation_action('ai_hide_post', 'post', s.target_id, v_report, v_note,
                                           jsonb_build_object('scan_id', s.id));
    else
      update public.post_comments set removed_at = now(), removed_reason = v_note
      where id = s.target_id and removed_at is null;
      perform public.log_moderation_action('ai_remove_comment', 'comment', s.target_id, v_report, v_note,
                                           jsonb_build_object('scan_id', s.id));
    end if;
  end if;
end;
$$;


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

alter table public.posts drop column if exists hidden_by_check;
alter table public.post_comments drop column if exists removed_by_check;

delete from supabase_migrations.schema_migrations where version = '20261212100700';

commit;
