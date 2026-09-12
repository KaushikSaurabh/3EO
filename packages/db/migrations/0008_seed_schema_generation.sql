-- Seed row for schema-generation (Tier B, LLM). New scope beyond the
-- original 29-task tracker (like ai-discovery-files-audit, TSK-030) -
-- there is no "fix missing schema" row in the original tracker, only
-- TSK-004's validation half. TSK-031 is the next free tracker id.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('schema-generation', 'TSK-031', 'B', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
