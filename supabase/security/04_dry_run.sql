-- supabase/security/04_dry_run.sql - Practice run of 04_hide_other_profiles.sql. It ends with rollback, so nothing is kept.
--
-- The same script as 04_hide_other_profiles.sql, only the last line differs. Expected: "Success. No rows returned".
-- An error message means the real script would fail too, so do not apply it then.
-- Test afterwards: 00_snapshot.sql still shows the policy profiles_select_leaderboard. Undo: not needed.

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

rollback;
