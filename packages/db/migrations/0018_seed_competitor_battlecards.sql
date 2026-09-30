-- Seed row for competitor-battlecards (Tier B, GEO).
-- Generates an AI-drafted side-by-side comparison of the tenant's brand
-- against its configured competitors. TSK-035 is the next free tracker
-- id after TSK-034 (ai-citation-setup-suggestion, 0016).
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('competitor-battlecards', 'TSK-035', 'B', 'GEO')
ON CONFLICT (task_id) DO NOTHING;
