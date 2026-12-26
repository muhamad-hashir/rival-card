-- supabase/security/03_rooms_size_limit.sql - Nobody can store huge texts in the rooms table.
--
-- What it does: at most 128 bytes for host_id and 1,024 bytes per player in players. The app writes about 36 bytes
-- and less than 200 bytes. Code, status and player_count are not repeated here, because the policies
-- rooms_insert_waiting and rooms_update_claim_waiting already allow only the right values.
-- Rooms that are already in the table are not checked ("not valid"), so this cannot fail because of an old room.
--
-- Order: 00_snapshot.sql > this file > 03_test.sql. Undo: 03_undo.sql.

begin;
-- Give up instead of making players wait
set local lock_timeout = '3s';

alter table public.rooms add constraint rooms_size_limit check (
  octet_length(host_id) <= 128
  and octet_length(players::text) <= 1024 * greatest(player_count, 1)
) not valid;

commit;
