-- Undo 20261212100000_reports_survive_deletion: reports by and about a person are deleted with
-- their account again, and a banned account can be deleted. Reports whose reporter already left
-- (reporter_id null, not from the AI check) are removed first, as the old cascade would have done,
-- so the old check can come back; reports about a deleted person keep their row.
begin;

drop function if exists public.can_delete_account(uuid);
drop trigger if exists refuse_banned_profile_delete on public.profiles;
drop function if exists public.refuse_banned_profile_delete();
drop trigger if exists user_reports_need_reporter on public.user_reports;
drop function if exists public.user_reports_need_reporter();

delete from public.user_reports where source <> 'ai' and reporter_id is null;

alter table public.user_reports
  drop constraint user_reports_reporter_id_fkey,
  add constraint user_reports_reporter_id_fkey
    foreign key (reporter_id) references public.profiles(id) on delete cascade,
  drop constraint user_reports_reported_user_id_fkey,
  add constraint user_reports_reported_user_id_fkey
    foreign key (reported_user_id) references public.profiles(id) on delete cascade,
  add constraint user_reports_reporter_check check (source = 'ai' or reporter_id is not null);

delete from supabase_migrations.schema_migrations where version = '20261212100000';

commit;
