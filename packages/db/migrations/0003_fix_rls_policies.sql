-- Fix RLS policies to use NULLIF for safe UUID conversion when app.current_tenant_id is empty or unset.
-- Also allow tenant_task_schedules to be queried across tenants when no tenant_id is set (runner tick query).

DROP POLICY IF EXISTS tenant_isolation ON tenant_properties;
DROP POLICY IF EXISTS tenant_isolation ON tenant_task_schedules;
DROP POLICY IF EXISTS tenant_isolation ON runs;
DROP POLICY IF EXISTS tenant_isolation ON job_run_steps;
DROP POLICY IF EXISTS tenant_isolation ON metrics;
DROP POLICY IF EXISTS tenant_isolation ON findings;
DROP POLICY IF EXISTS tenant_isolation ON usage_ledger;

CREATE POLICY tenant_isolation ON tenant_properties
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tenant_task_schedules_isolation ON tenant_task_schedules
  USING (
    NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
    OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
  );

CREATE POLICY tenant_isolation ON runs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tenant_isolation ON job_run_steps
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tenant_isolation ON metrics
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tenant_isolation ON findings
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE POLICY tenant_isolation ON usage_ledger
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
