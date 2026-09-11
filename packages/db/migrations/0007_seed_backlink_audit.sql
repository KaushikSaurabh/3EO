-- Seed row for TSK-003 / TSK-006 (own-site half) / DEL-004: backlink audit (Tier C, DataForSEO)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('backlink-audit', 'TSK-003', 'C', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
