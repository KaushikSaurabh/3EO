-- Seed row for TSK-008: page-speed remediation recommendations
-- (Tier B, LLM). Properly closes TSK-008 - psi-cwv only ever measured
-- CWV, this is the actual "improve page load speed" half.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('page-speed-recommendations', 'TSK-008', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
