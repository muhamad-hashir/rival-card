-- supabase/security/04_test.sql - Checks 04_hide_other_profiles.sql after it was applied.
-- Makes two test players and takes everything back at the end. Real players are not touched.
-- Expected: "Success", no message that starts with TEST FAILED.

begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'reader-test@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'other-test@example.com');
insert into public.profiles (id, email, nickname, is_guest)
values ('00000000-0000-4000-8000-000000000002', 'other-test@example.com', 'OtherTest', false);

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  me constant uuid := '00000000-0000-4000-8000-000000000001';
  changed integer;
begin
  if exists (select 1 from public.profiles) then
    raise exception 'TEST FAILED: a new player can read other profiles';
  end if;

  -- The first save of a new player, and a later save, the way the app does it
  insert into public.profiles (id, email, nickname, coins, is_guest, updated_at)
  values (me, 'reader-test@example.com', 'ReaderTest', 250, false, now())
  on conflict (id) do update set coins = excluded.coins, updated_at = excluded.updated_at;
  insert into public.profiles (id, email, nickname, coins, is_guest, updated_at)
  values (me, 'reader-test@example.com', 'ReaderTest', 300, false, now())
  on conflict (id) do update set coins = excluded.coins, updated_at = excluded.updated_at;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'TEST FAILED: a player could not save their own profile'; end if;

  if (select count(*) from public.profiles) <> 1
     or not exists (select 1 from public.profiles where id = me and coins = 300 and email <> '') then
    raise exception 'TEST FAILED: a player must see exactly their own profile';
  end if;
end $$;
rollback;

-- APP TEST, OLD VERSION (Play Store: versionCode 7 and 8)
--   1. Note coins, gems, level and avatars of a Google account.
--   2. Sign out, sign in with Google: all of them are the same, and Settings shows your email.
--   3. Win a Quick Match, then sign in on a second phone: the new coins are there.
--   4. Change your name, close the app fully, open it again: the new name is there.
--   5. Sign in with a Google account that never played: it starts with 250 coins and 10 gems.
-- APP TEST, NEW VERSION (versionCode 9, internal testing): the same 5 steps.
-- If anything is wrong: run 04_undo.sql.
