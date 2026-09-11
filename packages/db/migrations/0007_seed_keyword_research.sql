-- Seed row for TSK-005 / DEL-002: keyword research + keyword map (Tier C, DataForSEO)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('keyword-research', 'TSK-005', 'C', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
