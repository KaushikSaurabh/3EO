-- This project never uses Supabase's client-SDK/anon-key access pattern
-- (confirmed 2026-09-15: zero @supabase/* dependencies, zero
-- supabase-js/createClient/anon-key usage anywhere in the codebase -
-- the only two paths into this database are app_user, direct via
-- DATABASE_URL/pg, and postgres/service_role for admin work) but every
-- table still carried Supabase's default full-privilege grants to
-- anon/authenticated. Combined with tables that have RLS disabled
-- (tenants, tasks - see 0011) or a deliberately fail-open policy
-- (tenant_task_schedules's tenant_task_schedules_isolation, which
-- returns every tenant's rows when app.current_tenant_id is unset -
-- correct for the runner's own unscoped "what's due" scan, but an
-- anonymous PostgREST request looks identical to that unset-GUC case),
-- this meant real tenant data was readable with zero authentication via
-- Supabase's public REST API. Confirmed live and exploitable with a
-- plain curl using only the project's public anon key before this fix;
-- confirmed closed (401 on every table) after.
--
-- Requires an owner-level connection, same as 0011 - not runnable by
-- the app_user-driven runner tick. Applied directly against production,
-- _migrations row inserted by hand alongside it.
--
-- Guarded by role existence: anon/authenticated are Supabase platform
-- roles that don't exist on a vanilla local/CI Postgres (embedded-postgres
-- via packages/db/src/test-db.ts and dev-db.ts run this same migration
-- set to bootstrap a fresh test/dev database) - an unguarded REVOKE FROM
-- anon crashed every DB-backed test with "role anon does not exist" the
-- first time this ran end to end, caught by actually running the full
-- suite rather than trusting the registry tests alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated';
  END IF;
END $$;
