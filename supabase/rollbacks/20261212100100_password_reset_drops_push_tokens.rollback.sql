-- Undo 20261212100100_password_reset_drops_push_tokens: signing out everywhere keeps the push
-- tokens again (the 20261008100000 body).
begin;

create or replace function public.revoke_user_sessions(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.refresh_tokens where user_id = p_user::text;
  delete from auth.sessions where user_id = p_user;
$$;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

delete from supabase_migrations.schema_migrations where version = '20261212100100';

commit;
