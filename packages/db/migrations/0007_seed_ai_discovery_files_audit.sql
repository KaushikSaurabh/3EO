-- Seed row for TSK-030: AI-discovery files audit (llms.txt, ai.txt, etc.)
-- Task was built and registered in code (PR #22) but never got this
-- migration - found missing from production 2026-09-11 alongside
-- 0003-0006.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('ai-discovery-files-audit', 'TSK-030', 'A', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
