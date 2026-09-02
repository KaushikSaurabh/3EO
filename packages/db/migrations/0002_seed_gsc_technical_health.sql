-- Seed row for TSK-002: Run GSC technical health audit (crawl errors, index coverage, broken links)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('gsc-technical-health', 'TSK-002', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
