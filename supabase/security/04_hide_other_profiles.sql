-- supabase/security/04_hide_other_profiles.sql - Players can only read their own profile.
--
-- What it does: removes the policy profiles_select_leaderboard, which let every signed-in player read the email,
-- coins and stats of all players. Reading and saving your own profile stays as it is (profiles_select_own,
-- profiles_insert_own, profiles_update_own). No player data is changed.
-- No app version reads the profile of another player. A leaderboard screen would later need its own function.
--
-- Order: 00_snapshot.sql > 04_dry_run.sql > this file > 04_test.sql. Undo: 04_undo.sql.
-- All or nothing: if any step fails, nothing is changed.

begin;
-- Give up instead of making players wait
set local lock_timeout = '3s';

do $$
begin
  -- 04_undo.sql restores exactly this policy, so it must still be the one from the snapshot
  if not exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_select_leaderboard'
       and cmd = 'SELECT' and permissive = 'PERMISSIVE' and qual = '(is_guest = false)'
       and cardinality(roles) = 2 and roles @> array['anon', 'authenticated']::name[]
  ) then
    raise exception 'STOP: profiles_select_leaderboard is missing or different from the snapshot. Nothing was changed.';
  end if;
  -- Without this policy nobody could sign in anymore
  if not exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_select_own'
       and cmd = 'SELECT' and 'authenticated' = any (roles)
  ) then
    raise exception 'STOP: the policy profiles_select_own is missing. Nothing was changed.';
  end if;
end $$;

drop policy profiles_select_leaderboard on public.profiles;

do $$
begin
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.profiles'::regclass) or exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public' and tablename = 'profiles' and cmd in ('SELECT', 'ALL')
       and policyname <> 'profiles_select_own'
  ) then
    raise exception 'CHECK FAILED: other profiles can still be read. Nothing was changed.';
  end if;
end $$;

commit;
