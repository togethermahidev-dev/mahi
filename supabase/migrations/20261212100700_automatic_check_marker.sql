-- What the automatic check took down carries its own mark (security review 2026-12-12, follow-up
-- to S-111 in 20261212100500_staff_undo_only_real).
-- Before: "taken down by the automatic check" was read from an empty hidden_by / removed_by. Those
-- empty out too when the staff member who took something down later loses their account (on delete
-- set null), so their action then counted as the check's and only an admin could undo it.
-- After: posts.hidden_by_check and post_comments.removed_by_check say it outright. The automatic
-- check (complete_moderation_scan) sets them when it hides or removes; showing or restoring clears
-- them; a moderator hiding something already hidden changes nothing (staff_hide_post only hides
-- what is shown), so the mark stays. staff_unhide_post and staff_restore_comment ask for an admin
-- only when the mark is set. Messages are never taken down by the check, so any staff member can
-- restore a removed message. Existing rows are marked from the audit log: the check's own entry
-- (ai_hide_post / ai_remove_comment) written in the same transaction that took the item down.
-- Signed-in people still can't update posts or comments directly (20261006180000,
-- 20261015100000), so nobody but these functions writes the mark.
-- Test: supabase/tests/automatic_check_marker_test.sql (also staff_undo_only_real_test.sql)
-- Undo: supabase/rollbacks/20261212100700_automatic_check_marker.rollback.sql

alter table public.posts add column hidden_by_check boolean not null default false;
alter table public.post_comments add column removed_by_check boolean not null default false;

update public.posts p set hidden_by_check = true
where p.hidden_at is not null
  and exists (select 1 from public.moderation_actions a
              where a.action = 'ai_hide_post' and a.target_type = 'post' and a.target_id = p.id
                and a.created_at = p.hidden_at);
update public.post_comments c set removed_by_check = true
where c.removed_at is not null
  and exists (select 1 from public.moderation_actions a
              where a.action = 'ai_remove_comment' and a.target_type = 'comment' and a.target_id = c.id
                and a.created_at = c.removed_at);

-- The automatic check: as before (20261006100000), and it marks what it takes down.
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
      update public.posts set hidden_at = now(), hidden_reason = v_note, hidden_by_check = true
      where id = s.target_id and hidden_at is null;
      perform public.log_moderation_action('ai_hide_post', 'post', s.target_id, v_report, v_note,
                                           jsonb_build_object('scan_id', s.id));
    else
      update public.post_comments set removed_at = now(), removed_reason = v_note, removed_by_check = true
      where id = s.target_id and removed_at is null;
      perform public.log_moderation_action('ai_remove_comment', 'comment', s.target_id, v_report, v_note,
                                           jsonb_build_object('scan_id', s.id));
    end if;
  end if;
end;
$$;


-- The undo actions: as in 20261212100500, keyed off the mark.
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
  if v_post.hidden_by_check then
    perform public.require_staff(true);
  end if;
  update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null, hidden_by_check = false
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
  if v_comment.removed_by_check then
    perform public.require_staff(true);
  end if;
  update public.post_comments set removed_at = null, removed_by = null, removed_reason = null,
    removed_by_check = false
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
  update public.messages set removed_at = null, removed_by = null, removed_reason = null
  where id = p_message_id;
  perform public.log_moderation_action('restore_message', 'message', p_message_id, null, p_reason);
  return jsonb_build_object('ok', true, 'reports_closed', 0);
end;
$$;

revoke execute on function
  public.complete_moderation_scan(bigint, text, text, text[], jsonb, text, text, text),
  public.staff_unhide_post(uuid, text),
  public.staff_restore_comment(uuid, text),
  public.staff_restore_message(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.complete_moderation_scan(bigint, text, text, text[], jsonb, text, text, text)
to service_role;
grant execute on function
  public.staff_unhide_post(uuid, text),
  public.staff_restore_comment(uuid, text),
  public.staff_restore_message(uuid, text)
to authenticated;

notify pgrst, 'reload schema';
