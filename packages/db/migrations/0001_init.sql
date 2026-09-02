-- Phase 1 schema per BUILD_PLAN.md §2.
-- Row-level security is enabled from this first migration (PRD.md §5 decision:
-- cheap now, expensive to retrofit once real queries exist without it).

CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tenant_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,           -- 'gsc' | 'ga4' | 'gbp'
  property_type TEXT NOT NULL,      -- 'site_url' | 'property_id' | 'location_id'
  property_id TEXT NOT NULL,
  verified_at TIMESTAMPTZ,
  UNIQUE (tenant_id, provider, property_type, property_id)
);

CREATE TABLE tasks (
  task_id TEXT PRIMARY KEY,   -- stable internal slug, e.g. 'gsc-health' — never the tracker's TSK-id
  tracker_id TEXT NOT NULL,   -- maps to the tracker's TSK-*/DEL-* id, which gets renumbered; this column absorbs that churn
  tier TEXT NOT NULL,         -- 'A' | 'B' | 'C'
  pillar TEXT NOT NULL        -- 'SEO' | 'AEO' | 'GEO' | 'Cross'
);

CREATE TABLE tenant_task_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  cadence TEXT NOT NULL,      -- 'daily' | 'weekly' | 'monthly'
  timezone TEXT NOT NULL DEFAULT 'UTC',
  next_run_at TIMESTAMPTZ NOT NULL,
  last_run_at TIMESTAMPTZ,
  UNIQUE (tenant_id, task_id)
);

CREATE TABLE runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cadence TEXT NOT NULL,
  trigger_source TEXT NOT NULL,      -- 'cron' | 'manual'
  status TEXT NOT NULL DEFAULT 'running',  -- 'running' | 'succeeded' | 'failed'
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE job_run_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  step_name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'running' | 'succeeded' | 'failed'
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The enforced idempotency guarantee from BUILD_PLAN.md §2 — a DB constraint,
  -- not an application-level check-then-write. INSERT ... ON CONFLICT DO NOTHING
  -- is what makes an overlapping/retried run a no-op instead of a duplicate.
  UNIQUE (idempotency_key)
);

CREATE TABLE metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  run_id UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  metric_key TEXT NOT NULL,
  dimensions JSONB NOT NULL DEFAULT '{}'::jsonb,
  dimensions_hash TEXT NOT NULL,   -- computed app-side (stable hash of `dimensions`), indexed for the UNIQUE below
  value NUMERIC(20, 6) NOT NULL,
  period_date DATE NOT NULL,       -- what day the data is ABOUT
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),  -- WHEN we fetched it — GSC/GA4 data isn't final for 48-72h
  -- upsert-on-refetch target: a later fetch for the same period_date overwrites
  -- the provisional value instead of appending a second row (BUILD_PLAN.md §2)
  UNIQUE (tenant_id, metric_key, dimensions_hash, period_date)
);

CREATE TABLE findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  run_id UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  finding_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  entity_url TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE usage_ledger (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source TEXT NOT NULL,                -- 'dataforseo' | 'llm' | 'elmo'
  cost_usd NUMERIC(12, 6) NOT NULL,    -- real decimal precision — a naive (10,2) rounds fractional-cent
                                        -- DataForSEO costs to zero and silently invalidates this whole table
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row-level security. The app connects as a non-superuser role and sets
-- app.current_tenant_id (via SET LOCAL, per-transaction) before touching any
-- tenant-scoped table. The `true` arg to current_setting() makes an unset
-- variable resolve to NULL rather than erroring — NULL = tenant_id is never
-- true, so a job that forgets to set the tenant fails CLOSED (sees no rows),
-- not open.
ALTER TABLE tenant_properties      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_task_schedules  ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_run_steps          ENABLE ROW LEVEL SECURITY;
ALTER TABLE metrics                ENABLE ROW LEVEL SECURITY;
ALTER TABLE findings               ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger           ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tenant_properties
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON tenant_task_schedules
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON runs
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON job_run_steps
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON metrics
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON findings
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
CREATE POLICY tenant_isolation ON usage_ledger
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
