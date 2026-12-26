-- supabase/security/03_undo.sql - Takes back 03_rooms_size_limit.sql completely. No room is changed.
-- Test afterwards: 00_snapshot.sql shows only rooms_pkey as constraint of rooms, like before.

begin;
set local lock_timeout = '3s';
alter table public.rooms drop constraint rooms_size_limit;
commit;
