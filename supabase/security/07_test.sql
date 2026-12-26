-- supabase/security/07_test.sql - Checks 07_delete_account.sql after it was applied.
-- Run part A and part B one after the other: select the part, then press Run.

-- PART A - expected: true, false, true
select 'signed-in players can call it (must be true)' as test,
       has_function_privilege('authenticated', 'public.delete_my_account()', 'execute') as result
union all
select 'visitors can call it (must be false)',
       has_function_privilege('anon', 'public.delete_my_account()', 'execute')
union all
select 'profiles are linked to logins (must be true)', exists (
  select 1 from pg_catalog.pg_constraint
   where conrelid = 'public.profiles'::regclass and conname = 'profiles_id_fkey' and confdeltype = 'c');

-- PART B - makes two test players, deletes one, and takes everything back at the end. Real players are not touched.
-- Expected: "Success", no message that starts with TEST FAILED.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'delete-test@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'keep-test@example.com');
insert into public.profiles (id, nickname, is_guest) values
  ('00000000-0000-4000-8000-000000000001', 'DeleteTest', false),
  ('00000000-0000-4000-8000-000000000002', 'KeepTest', false);
insert into public.rooms (code, host_id, status, player_count, players) values
  ('0001', '00000000-0000-4000-8000-000000000001', 'waiting', 1, '[{"id":"00000000-0000-4000-8000-000000000001"}]'),
  ('0002', 'guest_test', 'playing', 2, '[{"id":"guest_test"},{"id":"00000000-0000-4000-8000-000000000001"}]'),
  ('0003', '00000000-0000-4000-8000-000000000002', 'waiting', 1, '[{"id":"00000000-0000-4000-8000-000000000002"}]');

set local role anon;
do $$
begin
  perform public.delete_my_account();
  raise exception 'TEST FAILED: a visitor could call the function';
exception when insufficient_privilege then null;
end $$;
reset role;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.delete_my_account();
  -- Tapping Delete again after a lost answer must not give an error
  perform public.delete_my_account();
end $$;
do $$
begin
  -- A second phone that is still signed in saves its old progress
  insert into public.profiles (id, nickname, is_guest)
  values ('00000000-0000-4000-8000-000000000001', 'DeleteTest', false)
  on conflict (id) do update set nickname = excluded.nickname;
  raise exception 'TEST FAILED: a deleted profile came back';
exception when foreign_key_violation then null;
end $$;
reset role;

do $$
begin
  if exists (select 1 from auth.users where id = '00000000-0000-4000-8000-000000000001') then
    raise exception 'TEST FAILED: the login is still there';
  end if;
  if exists (select 1 from public.profiles where id = '00000000-0000-4000-8000-000000000001') then
    raise exception 'TEST FAILED: the profile is still there';
  end if;
  if exists (select 1 from public.rooms where code in ('0001', '0002')) then
    raise exception 'TEST FAILED: a room of the player is still there';
  end if;
  if (select count(*) from auth.users where id = '00000000-0000-4000-8000-000000000002') <> 1
     or (select count(*) from public.profiles where id = '00000000-0000-4000-8000-000000000002') <> 1
     or (select count(*) from public.rooms where code = '0003') <> 1 then
    raise exception 'TEST FAILED: another player was deleted too';
  end if;
end $$;
rollback;

-- APP TEST, OLD VERSION (Play Store: versionCode 7 and 8), with a test Google account
--   1. Sign in, win a match, sign out, sign in again: everything is still there.
--   2. Sign in with a Google account that never played: it works, and a new row appears in profiles.
--   3. Delete Account: as before, only the phone is cleared. Signing in again brings the progress back.
-- APP TEST, NEW VERSION (versionCode 9), with a test Google account on two phones
--   1. Airplane mode, then Delete Account: an error message, and nothing is lost on the phone.
--   2. Online, Delete Account on phone 1: the row in profiles and the login in Authentication > Users are gone.
--   3. Win a match on phone 2, which is still signed in: no new row appears in profiles.
--   4. Sign in again on phone 1: a new account with 250 coins and 10 gems.
--   5. An account that bought an avatar: after deleting and signing in again, the avatar comes back from Google Play.
--   6. Delete as a guest: only the phone is cleared.
-- If anything is wrong: run 07_undo.sql.
