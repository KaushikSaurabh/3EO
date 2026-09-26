-- Seed row for ai-citation-setup-suggestion (Tier B, AEO). Task module and
-- registry.ts wiring have existed since the elmo-port work but were never
-- seeded into the tasks catalog, so no tenant could ever schedule it -
-- found while building the 2026-09-26 system blueprint. Uses only the LLM
-- client + a plain website fetch (no CDP/DataForSEO), so unlike
-- ai-citation-tracking (TSK-015) it is not infra-blocked. TSK-034 is the
-- next free tracker id after TSK-033 (alt-text-generation, 0015).
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('ai-citation-setup-suggestion', 'TSK-034', 'B', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
