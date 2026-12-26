-- supabase/security/07_delete_account.sql - Players can really delete their online account.
--
-- What it does:
--   1. Links every profile to its login. When a login is deleted, its profile goes too, also when you delete the
--      login by hand in Authentication > Users. A second phone cannot save a deleted profile again.
--   2. Adds delete_my_account(). A signed-in player can call it, and it deletes only the account of that player.
-- Old app versions never call it, so nothing changes for them.
-- Profiles that already have no login are not checked ("not valid"), so this cannot fail because of them.
--
-- Order: 00_snapshot.sql > this file > 07_test.sql > only then release versionCode 9. Undo: 07_undo.sql.
-- All or nothing: if any step fails, nothing is changed.

begin;
-- Give up instead of making players wait
set local lock_timeout = '3s';

do $$
begin
  if not has_table_privilege('auth.users', 'delete') then
    raise exception 'STOP: this database role may not delete logins. Nothing was changed.';
  end if;
end $$;

alter table public.profiles add constraint profiles_id_fkey
  foreign key (id) references auth.users (id) on delete cascade not valid;

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
begin
  if player is null then
    raise exception 'Sign in first';
  end if;
  delete from public.rooms
   where host_id = player::text
      or players @> jsonb_build_array(jsonb_build_object('id', player));
  -- The profile and all sessions are deleted together with the login
  delete from auth.users where id = player;
end $$;

-- By default everybody may call a new function
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

notify pgrst, 'reload schema';
commit;
