-- Infra/metadata tables that are deliberately NOT tenant-scoped (no
-- tenant_id column) keep getting auto-flagged/auto-RLS'd by Supabase's
-- own advisor tooling with no policy attached, which silently denies
-- every row to app_user rather than erroring - hit for tenants+tasks
-- once already (2026-09-06) and for _migrations again on 2026-09-15
-- (the second time caused a ~2-day production cron outage: an empty
-- SELECT on _migrations made the runner think nothing was applied and
-- try to re-run 0001_init.sql's own CREATE TABLE statements). Each
-- time this was only fixed by hand after the fact. Versioning the fix
-- so it's reproducible instead of tribal knowledge next time it recurs.
--
-- Requires an owner-level connection - app_user can never grant/revoke
-- its own RLS. Not runnable by the app_user-driven runner tick; apply
-- directly via an elevated connection (Supabase SQL editor / service
-- role) and insert the corresponding _migrations row by hand alongside
-- it, the same way 0008-0010 were caught up on 2026-09-15.
ALTER TABLE tenants DISABLE ROW LEVEL SECURITY;
ALTER TABLE tasks DISABLE ROW LEVEL SECURITY;
ALTER TABLE _migrations DISABLE ROW LEVEL SECURITY;
