-- Seed row for TSK-011: on-page content health triage (Tier B, LLM)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('on-page-content-health', 'TSK-011', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
