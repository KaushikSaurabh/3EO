-- Seed row for TSK-020: rank tracking (Tier C, DataForSEO)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('rank-tracking', 'TSK-020', 'C', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
