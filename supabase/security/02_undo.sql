-- supabase/security/02_undo.sql - Takes back 02_rooms_mass_change_guard.sql completely. No room is changed.
-- Test afterwards: run 00_snapshot.sql and compare it with the first one. Both must be the same, apart from counts.

begin;
set local lock_timeout = '3s';

drop trigger block_mass_room_delete on public.rooms;
drop trigger block_mass_room_update on public.rooms;
drop function rivalcard_private.block_mass_room_change();

-- The schema goes too, unless 01 still uses it
do $$
begin
  drop schema rivalcard_private;
exception when dependent_objects_still_exist then
  null;
end $$;

commit;
