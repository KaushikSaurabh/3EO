-- Seed row for health-score (Tier A, Cross).
-- TSK-036 is the next free tracker id after TSK-035 (competitor-battlecards, 0018).
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('health-score', 'TSK-036', 'A', 'Cross')
ON CONFLICT (task_id) DO NOTHING;
