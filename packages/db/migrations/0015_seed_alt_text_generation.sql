-- Seed row for alt-text-generation (Tier B, vision LLM). Closes the
-- remediation half of image-alt-audit (TSK-007, Tier A - detects missing
-- alt text via a crawl but never drafts the actual description). New
-- scope beyond the original 29-task tracker, same pattern as
-- internal-linking-remediation (TSK-032) - TSK-033 is the next free
-- tracker id.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('alt-text-generation', 'TSK-033', 'B', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
