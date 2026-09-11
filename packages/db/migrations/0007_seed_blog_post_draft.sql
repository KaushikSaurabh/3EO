-- Seed row for DEL-001: Blog Post Draft (Tier B, LLM content drafting)
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('blog-post-draft', 'DEL-001', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
