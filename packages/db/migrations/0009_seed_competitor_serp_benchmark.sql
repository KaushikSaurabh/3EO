-- Seed row for TSK-022: competitor SERP + share-of-voice benchmark
-- (Tier C, DataForSEO)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('competitor-serp-benchmark', 'TSK-022', 'C', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
