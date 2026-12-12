-- Undo 20261212100400_moderation_scan_failures_recorded: a check that can't be queued is only
-- noticed in the log again (the 20261006100000 body), and the failure records go.
begin;

create or replace function public.queue_moderation_scan()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.moderation_scans (target_type, target_id, user_id)
  values (case tg_table_name when 'posts' then 'post' else 'comment' end, new.id, new.user_id);
  return new;
exception when others then
  -- Never let the check stop someone posting.
  raise notice 'moderation scan not queued: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.queue_moderation_scan() from public, anon, authenticated;

drop table if exists public.moderation_scan_failures;

delete from supabase_migrations.schema_migrations where version = '20261212100400';

commit;
