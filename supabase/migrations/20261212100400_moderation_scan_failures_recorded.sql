-- A content check that can't be queued is recorded, not swallowed (security review 2026-12-12,
-- finding S-019). queue_moderation_scan (20261006100000_moderation) caught every error, raised a
-- notice nobody reads and let the post or comment through, so content could skip the check unseen.
-- It now writes the failure to moderation_scan_failures (server only; staff can read it), and the
-- post still goes up, as before ("never let the check stop someone posting"). If even that write
-- fails, the error is no longer caught and the post or comment is refused.
-- Reviewed and kept as is: notify_account_deletion (20261013100000) catches a failed post to the team channel;
-- that is a notice to the team, the deletion record itself is already saved, and nothing is
-- enforced by it.
-- Test: supabase/tests/moderation_scan_failures_test.sql
-- Undo: supabase/rollbacks/20261212100400_moderation_scan_failures_recorded.rollback.sql

create table public.moderation_scan_failures (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('post', 'comment')),
  target_id uuid not null,
  user_id uuid references public.profiles(id) on delete set null,
  error text not null,
  created_at timestamptz not null default now()
);
create index moderation_scan_failures_created on public.moderation_scan_failures (created_at desc);
alter table public.moderation_scan_failures enable row level security;
revoke all on public.moderation_scan_failures from anon, authenticated;
grant select on public.moderation_scan_failures to authenticated;
create policy moderation_scan_failures_staff_read on public.moderation_scan_failures
  for select to authenticated using (public.is_staff());

create or replace function public.queue_moderation_scan()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := case tg_table_name when 'posts' then 'post' else 'comment' end;
begin
  begin
    insert into public.moderation_scans (target_type, target_id, user_id)
    values (v_type, new.id, new.user_id);
  exception when others then
    -- The post still goes up, but the missed check is on record. If this insert fails too, the
    -- error stops the post.
    insert into public.moderation_scan_failures (target_type, target_id, user_id, error)
    values (v_type, new.id, new.user_id, left(sqlstate || ': ' || sqlerrm, 500));
  end;
  return new;
end;
$$;
revoke execute on function public.queue_moderation_scan() from public, anon, authenticated;
