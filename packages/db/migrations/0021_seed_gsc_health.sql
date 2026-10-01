-- Seed row for gsc-health (Tier A, SEO). Registered in
-- apps/runner/src/registry.ts (real GSC search-analytics trend metrics -
-- clicks/impressions/ctr/position) but never had a tasks catalog row -
-- unreachable by runTick. TSK-037 is the next free id after TSK-036
-- (health-score, 0019). Same bug class as 0019/0020.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('gsc-health', 'TSK-037', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
