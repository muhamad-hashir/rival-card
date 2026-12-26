-- supabase/security/02_test.sql - Checks 02_rooms_mass_change_guard.sql after it was applied.
-- Everything is taken back at the end. Expected: "Success", no message that starts with TEST FAILED.
-- The test rooms use codes 0001 to 0009, which the app never makes (it uses 1000 to 9999).

begin;
insert into public.rooms (code, host_id, status, player_count, players, created_at)
values
  ('0001', 'test', 'waiting',  1, '[{"id":"test"}]', now()),
  ('0002', 'test', 'waiting',  1, '[{"id":"test"}]', now()),
  ('0003', 'test', 'waiting',  1, '[{"id":"test"}]', now()),
  ('0004', 'test', 'waiting',  1, '[{"id":"test"}]', now()),
  ('0005', 'test', 'finished', 2, '[{"id":"test"}]', now()),
  ('0006', 'test', 'finished', 2, '[{"id":"test"}]', now()),
  ('0007', 'test', 'waiting',  1, '[{"id":"test"}]', now() - interval '3 hours'),
  ('0008', 'test', 'waiting',  1, '[{"id":"test"}]', now() - interval '3 hours');

set local role anon;
do $$
declare
  changed integer;
begin
  -- What the app does
  update public.rooms set status = 'playing', player_count = 2, updated_at = now(),
         players = '[{"id":"test"},{"id":"test2"}]'
   where code = '0001' and status = 'waiting';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'TEST FAILED: a player could not join a waiting room'; end if;

  delete from public.rooms where code = '0002';
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'TEST FAILED: a player could not remove one waiting room'; end if;

  delete from public.rooms where code in ('0005', '0006', '0007', '0008')
     and (status = 'finished' or player_count <= 0 or created_at < now() - interval '2 hours');
  get diagnostics changed = row_count;
  if changed <> 4 then raise exception 'TEST FAILED: the clean-up removed % of 4 old rooms', changed; end if;

  -- What an attacker does
  begin
    delete from public.rooms where code in ('0003', '0004');
    raise exception 'TEST FAILED: two active rooms were deleted at once';
  exception when raise_exception then
    if sqlerrm not like 'Only one active room%' then raise; end if;
  end;
  begin
    update public.rooms set status = 'playing', player_count = 2, updated_at = now(),
           players = '[{"id":"test"},{"id":"test2"}]'
     where code in ('0003', '0004') and status = 'waiting';
    raise exception 'TEST FAILED: two rooms were changed at once';
  exception when raise_exception then
    if sqlerrm not like 'Only one active room%' then raise; end if;
  end;
end $$;

-- The server itself is not limited
reset role;
delete from public.rooms where code in ('0003', '0004');
rollback;

-- APP TEST, OLD VERSION (Play Store: versionCode 7 and 8), with two phones
--   1. Quick Match on both within 5 seconds: they meet each other. Finish the match.
--   2. Table Editor > rooms: the row of that match is gone. Only if a signed-in player was in it: after a match
--      between two guests the row stays for up to 2 hours. That is the same as before this script.
--   3. Start Quick Match on one phone and cancel: its row is gone after a few seconds.
--   4. Start Quick Match on one phone and wait: a bot match starts, and the row is gone.
--   5. Create a private room and join it with the code: the match starts.
-- APP TEST, NEW VERSION (versionCode 9, internal testing), with two phones
--   1. Quick Match on both within 5 seconds: they meet at one table with two bots. Finish the match.
--   2. Table Editor > rooms: Quick Match of the new version makes no row at all, also when it is cancelled.
--   3. Create a private room on one phone and join it with the code on the other: the match starts. No row either.
--   4. One old and one new phone: Quick Match does NOT bring them together, that is intended. The old version searches
--      for two players and the new one for four. A private room with a code works between them.
-- Test once as a guest and once signed in. If anything is wrong: run 02_undo.sql.
