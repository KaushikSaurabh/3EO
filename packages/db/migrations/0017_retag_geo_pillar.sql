-- Pillar re-tag (UI_PRODUCTIZATION_PLAN.md sec 2, decided 2026-09-27): the GEO pillar was
-- nearly empty at the tasks.pillar level (only backlink-list) while the WE-Viral tracker
-- itself already calls ai-citation-tracking/ai-citation-setup-suggestion "GEO" work -
-- textbook Generative Engine Optimization (presence inside generative AI outputs), not
-- Answer Engine Optimization (structured markup/featured snippets). Re-tagging so the code
-- matches the tracker's own established categorization, and so a GEO pillar dashboard has
-- real content instead of one unrelated backlink deliverable.
UPDATE tasks SET pillar = 'GEO' WHERE task_id IN ('ai-citation-tracking', 'ai-citation-setup-suggestion');
UPDATE tasks SET pillar = 'SEO' WHERE task_id = 'backlink-list';
