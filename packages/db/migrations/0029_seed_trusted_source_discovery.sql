-- trusted-source-discovery (Tier B, SEO): proposes the official sites a brand's article writer may take facts from,
-- verifies each answers with a real page, and adopts only government/regulator/university domains by itself.
-- TSK-041 is the next free tracker id.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('trusted-source-discovery', 'TSK-041', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
