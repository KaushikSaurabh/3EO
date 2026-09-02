INSERT INTO tasks (task_id, tracker_id, tier, pillar) VALUES ('ga4-analysis', 'TSK-019', 'A', 'SEO') ON CONFLICT (task_id) DO NOTHING;
