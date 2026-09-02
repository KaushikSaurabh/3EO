-- Seed TSK-004: Validate live structured data against schema.org
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('schema-validation', 'TSK-004', 'A', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
