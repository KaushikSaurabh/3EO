-- Seed row for TSK-012: direct-answer/FAQ optimization (Tier B, LLM)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('direct-answer-optimization', 'TSK-012', 'B', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
