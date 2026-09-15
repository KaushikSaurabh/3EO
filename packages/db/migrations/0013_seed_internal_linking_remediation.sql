-- Seed row for internal-linking-remediation (Tier B, LLM). Closes the
-- remediation half of internal-linking-audit (TSK-010, Tier A, finds
-- broken/unreachable links but never recommends a fix). New scope
-- beyond the original 29-task tracker, same as ai-discovery-files-audit
-- (TSK-030) and schema-generation (TSK-031) - TSK-032 is the next free
-- tracker id.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('internal-linking-remediation', 'TSK-032', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
