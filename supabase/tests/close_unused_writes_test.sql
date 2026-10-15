-- Write rights nobody uses are closed (20261015120000_close_unused_writes). Each was already refused
-- by its table's rules (no policy allowed it); closing the right too means a rule added by mistake
-- later can't open it. The writes the app does use stay open.
begin;
select plan(11);

select ok(not has_table_privilege('authenticated', 'public.app_config', 'INSERT'), 'the app''s settings: no adding');
select ok(not has_table_privilege('authenticated', 'public.app_config', 'UPDATE'), 'the app''s settings: no changing');
select ok(not has_table_privilege('authenticated', 'public.app_config', 'DELETE'), 'the app''s settings: no deleting');
select ok(not has_table_privilege('authenticated', 'public.post_likes', 'UPDATE'), 'likes: no changing');
select ok(not has_table_privilege('authenticated', 'public.comment_likes', 'UPDATE'), 'comment likes: no changing');
select ok(not has_table_privilege('authenticated', 'public.user_blocks', 'UPDATE'), 'blocks: no changing');
select ok(not has_table_privilege('authenticated', 'public.profiles', 'DELETE'), 'profiles: no deleting (accounts go through delete-account)');

select ok(has_table_privilege('authenticated', 'public.app_config', 'SELECT'), 'the app''s settings can still be read');
select ok(has_table_privilege('authenticated', 'public.user_blocks', 'INSERT')
          and has_table_privilege('authenticated', 'public.user_blocks', 'DELETE'), 'blocking and unblocking still work');
select ok(has_table_privilege('authenticated', 'public.post_likes', 'INSERT')
          and has_table_privilege('authenticated', 'public.post_likes', 'DELETE'), 'liking still works');
select ok(has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'UPDATE'), 'your own profile can still be edited');

select * from finish();
rollback;
