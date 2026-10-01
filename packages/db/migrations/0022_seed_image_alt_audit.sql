-- Seed row for image-alt-audit (Tier A, AEO - pairs with the Tier B
-- alt-text-generation module; image accessibility also matters for AI
-- crawler/answer-engine readability, not just human a11y). Registered in
-- apps/runner/src/registry.ts but never had a tasks catalog row -
-- unreachable by runTick. TSK-038 is the next free id after TSK-037.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('image-alt-audit', 'TSK-038', 'A', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
