-- Add columns to artifacts for DEL-001 (blog-post-draft) and the Phase 2
-- ai_tell_lint gate generally. No new RLS policy is needed: these are new
-- columns on the existing `artifacts` table, which is already covered by
-- the `tenant_isolation` policy from 0002_artifacts.sql (RLS policies are
-- row-scoped, not column-scoped).

ALTER TABLE artifacts ADD COLUMN content TEXT;
ALTER TABLE artifacts ADD COLUMN status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'lint_failed', 'approved'));
ALTER TABLE artifacts ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE artifacts ADD COLUMN lint_output TEXT;
ALTER TABLE artifacts ADD COLUMN approved_at TIMESTAMPTZ;
