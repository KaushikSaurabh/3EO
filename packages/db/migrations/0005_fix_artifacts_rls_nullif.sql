-- artifacts was added in 0002_artifacts.sql, after 0003_fix_rls_policies.sql's
-- NULLIF fix already existed as a pattern for every other tenant_id-scoped
-- table - it just never got the same fix, since 0003 predates artifacts by
-- migration order but the two were apparently never reconciled. Confirmed
-- exploitable 2026-09-06/07 while building the internal Approve UI: a bare
-- query against artifacts on a pooled connection that previously ran
-- withTenant() casts a leftover empty string straight into a Postgres error
-- (invalid input syntax for type uuid: "") instead of filtering to zero
-- rows. Worked around at that one call site (loop tenants instead of a bare
-- query), but the underlying policy gap stays live for any future caller.

DROP POLICY IF EXISTS tenant_isolation ON artifacts;

CREATE POLICY tenant_isolation ON artifacts
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
