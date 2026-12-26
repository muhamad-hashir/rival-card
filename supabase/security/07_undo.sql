-- supabase/security/07_undo.sql - Takes back 07_delete_account.sql completely.
-- Accounts that players already deleted cannot be restored.
-- If versionCode 9 is already released: its Delete Account button shows an error after this, and nothing is lost.
-- Test afterwards: 00_snapshot.sql shows only profiles_pkey as constraint of profiles, and no delete_my_account.

begin;
set local lock_timeout = '3s';
drop function public.delete_my_account();
alter table public.profiles drop constraint profiles_id_fkey;
notify pgrst, 'reload schema';
commit;
