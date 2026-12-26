-- supabase/security/03_test.sql - Checks 03_rooms_size_limit.sql after it was applied.
-- Everything is taken back at the end. Expected: "Success", no message that starts with TEST FAILED.

begin;
set local role anon;
do $$
declare
  changed integer;
begin
  -- What the app does, with a name longer than the app allows (16 emojis) and the longest avatar id
  insert into public.rooms (code, host_id, status, player_count, players)
  values ('0001', 'guest_test', 'waiting', 1, jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'name', repeat('😀', 16), 'avatarId', 'golden_phoenix')));

  -- Joining must also work next to a host entry of almost 1,024 bytes
  insert into public.rooms (code, host_id, status, player_count, players)
  values ('0002', 'guest_test', 'waiting', 1, jsonb_build_array(jsonb_build_object('id', repeat('x', 1000))));
  update public.rooms set status = 'playing', player_count = 2, updated_at = now(),
         players = players || jsonb_build_array(
           jsonb_build_object('id', gen_random_uuid(), 'name', repeat('😀', 16), 'avatarId', 'golden_phoenix'))
   where code = '0002' and status = 'waiting';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'TEST FAILED: a player could not join a room'; end if;

  -- What an attacker does
  begin
    insert into public.rooms (code, host_id, status, player_count, players)
    values ('0003', repeat('x', 129), 'waiting', 1, '[{"id":"test"}]');
    raise exception 'TEST FAILED: a very long host_id was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.rooms (code, host_id, status, player_count, players)
    values ('0004', 'guest_test', 'waiting', 1, jsonb_build_array(jsonb_build_object('id', repeat('x', 1100))));
    raise exception 'TEST FAILED: a very long players text was accepted';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- APP TEST, OLD VERSION (Play Store: versionCode 7 and 8), with two phones, as a guest and signed in
--   1. Set the longest possible name on both phones, also one with emojis.
--   2. Quick Match on both within 5 seconds: they meet each other.
--   3. Start Quick Match on one phone and cancel, then start again: it still works.
-- APP TEST, NEW VERSION (versionCode 9): the same steps. In step 2 they meet at one table with two bots. The new version
-- writes no row in rooms, so this rule cannot stop it. One old and one new phone do not meet in Quick Match, that is
-- intended; a private room with a code works between them.
-- If anything is wrong: run 03_undo.sql.
