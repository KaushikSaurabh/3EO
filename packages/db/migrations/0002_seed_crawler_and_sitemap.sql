-- Seed migration for TSK-001 (ai-crawler-audit) and TSK-009 (sitemap-review)

INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('ai-crawler-audit', 'TSK-001', 'A', 'AEO')
ON CONFLICT (task_id) DO NOTHING;

INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('sitemap-review', 'TSK-009', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
