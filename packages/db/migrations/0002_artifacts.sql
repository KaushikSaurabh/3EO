-- 0002_artifacts.sql
-- Artifacts table for DEL-* deliverables and generated reports (BUILD_PLAN.md §2)

CREATE TABLE artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  storage_ref TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable Row-Level Security on artifacts table
ALTER TABLE artifacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON artifacts
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid);

-- Seed tasks for deliverable modules (TSK-024 / DEL-005)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES
  ('monthly-report', 'TSK-024', 'A', 'Cross'),
  ('audit-report', 'DEL-005', 'A', 'Cross')
ON CONFLICT (task_id) DO NOTHING;
