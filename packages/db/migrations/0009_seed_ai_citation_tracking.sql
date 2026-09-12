-- Seed row for TSK-015 (Tier C, Elmo). One task module (ai-citation-tracking)
-- covers three tracker items via the same brand-analytics call:
-- TSK-013 (brand mentions/co-occurrences, via visibility), TSK-015 (AI
-- citation tracking across engines, via the per-model breakdown), and
-- TSK-023 (citation share vs competitors, via shareOfVoice). TSK-015 is
-- the primary mapping since it's the closest literal match.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('ai-citation-tracking', 'TSK-015', 'C', 'AEO')
ON CONFLICT (task_id) DO NOTHING;
