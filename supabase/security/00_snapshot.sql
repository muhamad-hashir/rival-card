-- supabase/security/00_snapshot.sql - Shows the current rules. READ ONLY: this changes nothing.
--
-- How to use: Supabase > SQL Editor > paste everything > Run. Export the result as CSV and keep it.
-- It holds rules, counts and column names, but no player data. Run it BEFORE the other files.
--
-- Test: it works when you see rows of the kinds policy, rls, grant, column and constraint.
-- App test and undo: not needed, because nothing changes.

select 'policy' as kind, tablename::text || '.' || policyname::text as name,
       format('%s | to %s | using (%s) | check (%s) | %s', cmd, roles, qual, with_check, permissive) as detail
  from pg_catalog.pg_policies where schemaname = 'public'
union all
select 'rls', relname::text, format('enabled=%s forced=%s', relrowsecurity, relforcerowsecurity)
  from pg_catalog.pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
union all
select 'grant', table_name::text,
       grantee::text || ': ' || string_agg(privilege_type::text, ', ' order by privilege_type::text)
  from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
 group by table_name, grantee
union all
select 'column', table_name::text || '.' || column_name::text,
       format('%s | nullable=%s | default=%s', data_type, is_nullable, column_default)
  from information_schema.columns where table_schema = 'public'
union all
select 'constraint', conrelid::regclass::text, conname::text || ': ' || pg_get_constraintdef(oid)
  from pg_catalog.pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0
union all
select 'index', tablename::text, indexdef from pg_catalog.pg_indexes where schemaname = 'public'
union all
select 'trigger', tgrelid::regclass::text, pg_get_triggerdef(oid)
  from pg_catalog.pg_trigger
 where not tgisinternal and tgrelid in (select oid from pg_catalog.pg_class where relnamespace = 'public'::regnamespace)
union all
select 'view', viewname::text, definition from pg_catalog.pg_views where schemaname = 'public'
union all
select 'function', oid::regprocedure::text,
       format('owner=%s | security_definer=%s | access=%s', pg_get_userbyid(proowner), prosecdef, proacl)
  from pg_catalog.pg_proc where pronamespace = 'public'::regnamespace
union all
select 'realtime', schemaname::text || '.' || tablename::text, 'published in supabase_realtime'
  from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime'
union all
select 'extension', extname::text, extversion from pg_catalog.pg_extension where extname = 'pg_cron'
union all
select 'schema', nspname::text, 'made by these security scripts'
  from pg_catalog.pg_namespace where nspname = 'rivalcard_private'
union all
select 'login', 'accounts with ' || provider, count(*)::text from auth.identities group by provider
union all
select 'login', 'email-only accounts', count(*)::text from auth.users u
 where not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
union all
select 'login', 'email-only accounts used in the last 90 days', count(*)::text from auth.users u
 where u.last_sign_in_at > now() - interval '90 days'
   and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
union all
select 'check', 'profiles without a login (matters for 07)', count(*)::text from public.profiles p
 where not exists (select 1 from auth.users u where u.id = p.id)
union all
select 'check', 'rooms that 03 would refuse (should be 0)', count(*)::text from public.rooms
 where octet_length(host_id) > 128 or octet_length(players::text) > 1024 * greatest(player_count, 1)
 order by 1, 2, 3;
