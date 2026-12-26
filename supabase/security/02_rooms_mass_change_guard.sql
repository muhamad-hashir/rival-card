-- supabase/security/02_rooms_mass_change_guard.sql - Nobody can wipe or change all online rooms in one go.
--
-- What it does: a player's request may change only one active room at a time. Active means waiting or playing, not
-- empty, and made in the last hour. The clean-up of finished, empty and old rooms works as before.
-- What it does not do: someone can still delete rooms one by one. That needs a new app version (phase 3).
-- The server's own clean-up (cleanup_stale_rooms) and the dashboard are not limited.
--
-- Order: 00_snapshot.sql > this file > 02_test.sql. Undo: 02_undo.sql. All or nothing: a failure changes nothing.

begin;
-- Give up instead of making players wait
set local lock_timeout = '3s';

do $$
begin
  if exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.rooms'::regclass
              and tgname in ('block_mass_room_delete', 'block_mass_room_update')) then
    raise exception 'STOP: this script already ran. Nothing was changed.';
  end if;
  -- The app finds a room by its code. If two rooms could share a code, one normal delete could count as two.
  if not exists (
    select 1 from pg_catalog.pg_index i
      join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
     where i.indrelid = 'public.rooms'::regclass and i.indisunique and i.indpred is null
       and i.indnkeyatts = 1 and a.attname = 'code'
  ) then
    raise exception 'STOP: room codes are not unique in this database. Nothing was changed.';
  end if;
end $$;

-- A place the app and players cannot reach
create schema if not exists rivalcard_private;
revoke all on schema rivalcard_private from public, anon, authenticated;

create function rivalcard_private.block_mass_room_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') and (
    select count(*) from old_rows r
     where tg_op = 'UPDATE'
        or (r.status in ('waiting', 'playing')
            and r.player_count > 0
            and r.created_at > now() - interval '1 hour')
  ) > 1 then
    raise exception 'Only one active room can be changed at a time';
  end if;
  return null;
end $$;

-- Two triggers, because Postgres allows only one event per trigger here
create trigger block_mass_room_delete after delete on public.rooms
  referencing old table as old_rows
  for each statement execute function rivalcard_private.block_mass_room_change();
create trigger block_mass_room_update after update on public.rooms
  referencing old table as old_rows
  for each statement execute function rivalcard_private.block_mass_room_change();

commit;
