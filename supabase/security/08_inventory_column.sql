-- supabase/security/08_inventory_column.sql - Card backs, emotes and choices are saved online too.
--
-- What it does: adds one column, inventory, to profiles. It holds the bought card backs and emotes, what is equipped,
-- the play options, if the tutorial is finished, and the coins won against bots today. No player data is changed.
-- Access: the policies and grants of profiles count for the new column too, so no new ones are needed. A player can
-- only write the own row. The script checks this and stops if it is different.
-- Old app versions (7 and 8) name the columns they save, so they never touch this one.
-- Until this file is applied, versionCode 9 keeps these items on the phone and tries again later.
--
-- Order: 00_snapshot.sql > 08_dry_run.sql > this file > 08_test.sql. Best before you release versionCode 9.
-- Undo: 08_undo.sql, but read it first. All or nothing: if any step fails, nothing is changed.

begin;
-- Give up instead of making players wait
set local lock_timeout = '3s';

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_attribute
     where attrelid = 'public.profiles'::regclass and attname = 'inventory' and not attisdropped
  ) then
    raise exception 'STOP: the column inventory already exists. Nothing was changed.';
  end if;
  -- The new column has no rules of its own. These two decide who may write a row, so they must be as in the snapshot.
  if (select count(*) from pg_catalog.pg_policies
       where schemaname = 'public' and tablename = 'profiles' and 'authenticated' = any (roles)
         and ((policyname = 'profiles_update_own' and cmd = 'UPDATE' and qual like '%auth.uid()%'
               and coalesce(with_check, qual) like '%auth.uid()%')
           or (policyname = 'profiles_insert_own' and cmd = 'INSERT' and with_check like '%auth.uid()%'))) <> 2 then
    raise exception 'STOP: profiles_update_own or profiles_insert_own is missing or different. Nothing was changed.';
  end if;
end $$;

-- Old rows and saves of old app versions get the empty value {}. With a fixed default the table is not rewritten.
alter table public.profiles add column inventory jsonb not null default '{}'::jsonb;

-- The app writes less than 2,000 bytes. New rows and every save are checked.
alter table public.profiles add constraint profiles_inventory_limit check (
  jsonb_typeof(inventory) = 'object' and octet_length(inventory::text) <= 8192
);

comment on column public.profiles.inventory is
  'Card backs, emotes and choices of the player. v = version of the format. Written by the app from versionCode 9.';

do $$
declare
  privilege text;
begin
  foreach privilege in array array['select', 'insert', 'update'] loop
    if not has_column_privilege('authenticated', 'public.profiles', 'inventory', privilege) then
      raise exception 'CHECK FAILED: signed-in players may not % the new column. Nothing was changed.', privilege;
    end if;
    if has_column_privilege('anon', 'public.profiles', 'inventory', privilege) then
      raise exception 'CHECK FAILED: visitors may % the new column. Nothing was changed.', privilege;
    end if;
  end loop;
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.profiles'::regclass) then
    raise exception 'CHECK FAILED: row level security is off for profiles. Nothing was changed.';
  end if;
end $$;

-- Lets the app use the column right away
notify pgrst, 'reload schema';
commit;
