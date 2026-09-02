-- Seed TSK-021 (Report on Core Web Vitals / PageSpeed scores)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('psi-cwv', 'TSK-021', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
