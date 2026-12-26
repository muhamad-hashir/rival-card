-- supabase/security/08_test.sql - Checks 08_inventory_column.sql after it was applied.
-- Run part A and part B one after the other: select the part, then press Run.

-- PART A - expected: true, true, true, false, 0
select 'signed-in players can read it (must be true)' as test,
       has_column_privilege('authenticated', 'public.profiles', 'inventory', 'select')::text as result
union all
select 'signed-in players can save it in a new row (must be true)',
       has_column_privilege('authenticated', 'public.profiles', 'inventory', 'insert')::text
union all
select 'signed-in players can change it (must be true)',
       has_column_privilege('authenticated', 'public.profiles', 'inventory', 'update')::text
union all
select 'visitors can read it (must be false)',
       has_column_privilege('anon', 'public.profiles', 'inventory', 'select')::text
union all
select 'rows without a value (must be 0)', count(*)::text from public.profiles where inventory is null;

-- PART B - makes test players, saves as them, and takes everything back at the end. Real players are not touched.
-- Expected: "Success", no message that starts with TEST FAILED.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'items-test@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'other-test@example.com'),
  ('00000000-0000-4000-8000-000000000003', 'old-app-test@example.com');
insert into public.profiles (id, nickname, is_guest, updated_at) values
  ('00000000-0000-4000-8000-000000000001', 'ItemsTest', false, '2026-01-01T10:00:00Z'),
  ('00000000-0000-4000-8000-000000000002', 'OtherTest', false, '2026-01-01T10:00:00Z');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  me constant uuid := '00000000-0000-4000-8000-000000000001';
  other constant uuid := '00000000-0000-4000-8000-000000000002';
  items constant jsonb := '{"v":1,"owned":["card_back_crimson","emote_thinking"]}';
  changed integer;
begin
  -- The new version saves items
  update public.profiles set inventory = items, coins = 400, updated_at = '2026-01-01T11:00:00Z'
   where id = me and updated_at = '2026-01-01T10:00:00Z';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'TEST FAILED: a player could not save items'; end if;

  -- A second phone that has not seen this save must not overwrite it
  update public.profiles set inventory = '{}', updated_at = '2026-01-01T11:30:00Z'
   where id = me and updated_at = '2026-01-01T10:00:00Z';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'TEST FAILED: an old state was written over a newer one'; end if;

  -- An old version (7 or 8) saves the columns it knows
  insert into public.profiles (id, nickname, coins, is_guest, updated_at)
  values (me, 'ItemsTest', 500, false, '2026-01-01T12:00:00Z')
  on conflict (id) do update
    set nickname = excluded.nickname, coins = excluded.coins, is_guest = excluded.is_guest,
        updated_at = excluded.updated_at;
  if (select inventory from public.profiles where id = me) is distinct from items then
    raise exception 'TEST FAILED: the save of an old version changed the items';
  end if;

  -- Items of another player
  update public.profiles set inventory = '{}' where id = other;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'TEST FAILED: a player could change the items of another player'; end if;
end $$;

do $$
begin
  update public.profiles set inventory = jsonb_build_object('owned', repeat('x', 9000))
   where id = '00000000-0000-4000-8000-000000000001';
  raise exception 'TEST FAILED: a huge text was accepted';
exception when check_violation then null;
end $$;
do $$
begin
  update public.profiles set inventory = '[]' where id = '00000000-0000-4000-8000-000000000001';
  raise exception 'TEST FAILED: a list was accepted';
exception when check_violation then null;
end $$;
reset role;

-- A new player with an old version
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
insert into public.profiles (id, nickname, is_guest) values
  ('00000000-0000-4000-8000-000000000003', 'OldAppTest', false);
do $$
begin
  if (select inventory from public.profiles where id = '00000000-0000-4000-8000-000000000003') <> '{}'::jsonb then
    raise exception 'TEST FAILED: a new row of an old version has no empty value';
  end if;
end $$;
reset role;

set local role anon;
do $$
begin
  perform inventory from public.profiles limit 1;
  raise exception 'TEST FAILED: a visitor could read items';
exception when insufficient_privilege then null;
end $$;
reset role;
rollback;

-- APP TEST, NEW VERSION (versionCode 9), with a test Google account
--   1. Buy a card back and an emote, and wait until the profile says "Saved online".
--   2. Table Editor > profiles > your row: inventory lists both under "owned".
--   3. Sign out, and sign in on a second phone: both items are there, and the card back is equipped.
-- APP TEST, OLD VERSION (Play Store: versionCode 7 or 8), with the same account
--   1. Sign in and win a match: coins and level change in the row, and inventory stays the same.
--   2. Sign in with a Google account that never played: it works, and inventory of the new row is {}.
-- If anything is wrong: read 08_undo.sql.
