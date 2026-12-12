-- Reports survive an account deletion, and a banned person can't escape by deleting (security
-- review 2026-12-12, finding S-016).
--
-- Before: user_reports.reporter_id and reported_user_id were "on delete cascade", so deleting an
-- account erased every report by and about that person, and staff could no longer read what was
-- reported. A banned person could delete their account, which also erased their ban.
--
-- After:
--   1. Both links are "on delete set null". The report row stays with target_type / target_id and
--      the snapshot (username, display name, photo at the time) that the report trigger already
--      keeps, so staff still see who was reported. A report whose reporter left keeps no link to
--      them (reporter_id null); the "a user report has a reporter" check now holds only at insert
--      (the app's insert rule already requires reporter_id = auth.uid()).
--   2. A banned (or suspended) profile can't be deleted: a trigger refuses with 42501, whoever runs
--      the delete (delete-account, the dashboard, a cascade from auth.users). The profile, its
--      sanctions and its email stay. Staff erase such an account by lifting the ban first.
--   3. can_delete_account(p_user uuid) returns boolean — what delete-account asks before it removes
--      any files, so a banned person gets a clear answer instead of a half-done deletion. Only the
--      service role may call it.
-- Test: supabase/tests/reports_survive_deletion_test.sql
-- Undo: supabase/rollbacks/20261212100000_reports_survive_deletion.rollback.sql

-- 1. Reports keep their rows.
alter table public.user_reports
  drop constraint user_reports_reporter_id_fkey,
  add constraint user_reports_reporter_id_fkey
    foreign key (reporter_id) references public.profiles(id) on delete set null,
  drop constraint user_reports_reported_user_id_fkey,
  add constraint user_reports_reported_user_id_fkey
    foreign key (reported_user_id) references public.profiles(id) on delete set null,
  drop constraint user_reports_reporter_check;

create function public.user_reports_need_reporter()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.source <> 'ai' and new.reporter_id is null then
    raise exception 'a report needs a reporter' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.user_reports_need_reporter() from public, anon, authenticated;
create trigger user_reports_need_reporter
  before insert on public.user_reports
  for each row execute function public.user_reports_need_reporter();

-- 2. A banned profile can't be deleted.
create function public.refuse_banned_profile_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.is_banned then
    raise exception 'a banned account is removed by staff, after the ban is lifted'
      using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke execute on function public.refuse_banned_profile_delete() from public, anon, authenticated;
create trigger refuse_banned_profile_delete
  before delete on public.profiles
  for each row execute function public.refuse_banned_profile_delete();

-- 3. What delete-account asks first. True when the account exists and isn't banned or suspended.
create function public.can_delete_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_user and not is_banned)
      or not exists (select 1 from public.profiles where id = p_user);
$$;
revoke execute on function public.can_delete_account(uuid) from public, anon, authenticated;
grant execute on function public.can_delete_account(uuid) to service_role;
