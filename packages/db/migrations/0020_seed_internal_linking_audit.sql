-- Seed row for internal-linking-audit (Tier A, SEO). Registered in
-- apps/runner/src/registry.ts and referenced as TSK-010 by the
-- internal-linking-remediation migration's own comment, but never had its
-- own row in the tasks catalog - unreachable by runTick despite being
-- real, working code. Same bug class as 0019_seed_health_score.sql.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('internal-linking-audit', 'TSK-010', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
