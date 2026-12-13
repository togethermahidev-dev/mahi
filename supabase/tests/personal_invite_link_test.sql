-- One personal invite link for a whole group chat (owner, 2026-12-13): many new people can join
-- from it, up to a cap; each follows the inviter (a request when the inviter is private); a
-- stranger with an old account, a blocked person and the inviter are refused.
-- Migration: 20261213201000_personal_invite_link.
begin;
select plan(24);

update public.app_config set invite_links_enabled = true, max_open_invites = 10,
  personal_invite_max_claims = 50;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000fb101', 'pil-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb102', 'pil-n1@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb103', 'pil-n2@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb104', 'pil-n3@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb105', 'pil-old@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb106', 'pil-blocked@example.invalid'),
  ('00000000-0000-0000-0000-0000000fb107', 'pil-private@example.invalid');
insert into public.profiles (id, username, timezone) values
  ('00000000-0000-0000-0000-0000000fb101', 'pil_a', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb102', 'pil_n1', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb103', 'pil_n2', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb104', 'pil_n3', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb105', 'pil_old', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb106', 'pil_blocked', 'Europe/London'),
  ('00000000-0000-0000-0000-0000000fb107', 'pil_private', 'Europe/London');
update public.profiles set created_at = now() - interval '3 days'
where id in ('00000000-0000-0000-0000-0000000fb101', '00000000-0000-0000-0000-0000000fb105',
             '00000000-0000-0000-0000-0000000fb107');
update public.profiles set is_private = true where id = '00000000-0000-0000-0000-0000000fb107';
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000fb101', '00000000-0000-0000-0000-0000000fb106');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;
create table pg_temp.ids (name text primary key, token text);
grant all on pg_temp.ids to authenticated;
create function pg_temp.token(p_name text) returns text language sql as $$
  select token from pg_temp.ids where name = p_name;
$$;
create function pg_temp.follows(p_from text, p_to text) returns boolean language sql as $$
  select exists (select 1 from public.follows f
                 join public.profiles a on a.id = f.follower_id and a.username = p_from
                 join public.profiles b on b.id = f.following_id and b.username = p_to);
$$;

-- 1. Signed out: nothing.
set local role anon;
select throws_ok($$select public.get_personal_invite()$$, '42501', null,
  'signed out, no personal link');
reset role;

-- 2. The inviter's link: the same one every time, never runs out by time, not an open invite.
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb101');
insert into pg_temp.ids select 'a', public.get_personal_invite() ->> 'token';
select is(public.get_personal_invite() ->> 'token', pg_temp.token('a'),
  'asking again hands back the same link');
reset role;
select ok((select reusable and expires_at = 'infinity' and challenge_id is null
           from public.invites where token = pg_temp.token('a')),
  'it is reusable, with no tag and no end date');
select is(public.open_invite_count('00000000-0000-0000-0000-0000000fb101'), 0,
  'it does not use up an open invite');

-- 3. Two people from the same chat both join and follow each other with the inviter.
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb102');
select is(public.claim_invite(pg_temp.token('a')) ->> 'follow_status', 'following',
  'the first person joins');
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb103');
select is(public.claim_invite(pg_temp.token('a')) ->> 'follow_status', 'following',
  'the second person from the same chat joins too');
reset role;
select ok(pg_temp.follows('pil_n2', 'pil_a') and pg_temp.follows('pil_a', 'pil_n2')
          and pg_temp.follows('pil_n1', 'pil_a') and pg_temp.follows('pil_a', 'pil_n1'),
  'both follow the inviter and are followed back');
select is((select count(*)::int from public.notifications
           where user_id = '00000000-0000-0000-0000-0000000fb101' and type = 'invite_joined'), 2,
  'the inviter hears about each');
select ok((select claimed_at is null from public.invites where token = pg_temp.token('a')),
  'the link itself is never marked used');

-- 4. The same person again: the same answer, no second claim.
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb102');
select is(public.claim_invite(pg_temp.token('a')) ->> 'follow_status', 'following',
  'claiming again answers the same');
reset role;
select is((select count(*)::int from public.invite_claims where token = pg_temp.token('a')), 2,
  'and records nobody twice');

-- 5. Strangers are refused.
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb105');
select throws_ok(format('select public.claim_invite(%L)', pg_temp.token('a')), '22023',
  'invites are for new accounts', 'an older account cannot use it to make the inviter follow it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb106');
select throws_ok(format('select public.claim_invite(%L)', pg_temp.token('a')), '22023',
  'that invite is not valid', 'someone the inviter blocked cannot use it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb101');
select throws_ok(format('select public.claim_invite(%L)', pg_temp.token('a')), '22023',
  'that invite is your own', 'the inviter cannot use it');
select throws_ok($$select * from public.invite_claims$$, '42501', null,
  'nobody reads who joined straight from the table');

-- 6. Not in "Your invites", and never taken back as unsent.
select is((select count(*)::int from public.get_my_invites() where token = pg_temp.token('a')), 0,
  'the personal link is not listed in your invites');
select is(public.discard_unsent_invite(pg_temp.token('a')), false,
  'it is never discarded as unsent');
reset role;
select ok(exists (select 1 from public.invites where token = pg_temp.token('a')), 'and it stays');

-- 7. The cap: a full link is closed, and the next ask makes a fresh one.
update public.app_config set personal_invite_max_claims = 2;
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb104');
select throws_ok(format('select public.claim_invite(%L)', pg_temp.token('a')), '22023',
  'that invite has been used by too many people', 'a full link takes nobody else');
reset role;
select is((public.get_invite_preview(pg_temp.token('a')) ->> 'open')::boolean, false,
  'the invite page says a full link is closed');
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb101');
select isnt(public.get_personal_invite() ->> 'token', pg_temp.token('a'),
  'a full link is replaced by a fresh one');
reset role;
update public.app_config set personal_invite_max_claims = 50;

-- 8. From a private account, the claimer's follow is a request; the inviter follows them.
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb107');
insert into pg_temp.ids select 'p', public.get_personal_invite() ->> 'token';
reset role;
select ok((public.get_invite_preview(pg_temp.token('p')) ->> 'follow_request')::boolean,
  'the invite page says your follow will be a request');
select pg_temp.as_user('00000000-0000-0000-0000-0000000fb104');
select is(public.claim_invite(pg_temp.token('p')) ->> 'follow_status', 'requested',
  'joining from a private account makes the follow a request');
reset role;
select ok(pg_temp.follows('pil_private', 'pil_n3') and not pg_temp.follows('pil_n3', 'pil_private')
          and exists (select 1 from public.follow_requests
                      where requester_id = '00000000-0000-0000-0000-0000000fb104'
                        and target_id = '00000000-0000-0000-0000-0000000fb107'),
  'the inviter follows them and their follow waits for approval');

select * from finish();
rollback;
