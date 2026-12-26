-- supabase/security/04_undo.sql - Takes back 04_hide_other_profiles.sql completely.
-- After this, players can read each other's email, coins and stats again.
-- Test afterwards: 00_snapshot.sql shows the policy profiles.profiles_select_leaderboard exactly like before.

begin;
set local lock_timeout = '3s';
create policy profiles_select_leaderboard on public.profiles
  as permissive for select to anon, authenticated using (is_guest = false);
commit;
