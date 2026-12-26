-- supabase/security/08_undo.sql - Takes back 08_inventory_column.sql completely.
-- WARNING: this deletes the card backs, emotes and choices that are saved online. Phones keep what is on them, and
-- versionCode 9 uploads it again if you apply 08 later. But items of a player who is on no phone anymore are gone.
--
-- STEP 1 - Make a copy first: run only this line, and export the result as CSV.
select id, inventory from public.profiles where inventory <> '{}'::jsonb;

-- STEP 2 - Then select everything from here to the end, and press Run.
-- Test afterwards: 00_snapshot.sql shows no column profiles.inventory and no constraint profiles_inventory_limit.
begin;
set local lock_timeout = '3s';
-- The size limit belongs to the column and goes with it
alter table public.profiles drop column inventory;
notify pgrst, 'reload schema';
commit;
