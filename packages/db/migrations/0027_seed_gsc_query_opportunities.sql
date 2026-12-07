-- gsc-query-opportunities (Tier A, SEO, free): which searches already show the site but sit off the first page.
-- It is the "learning" behind Studio's article topic suggestions. TSK-040 is the next free tracker id.
--
-- Also corrects a collision from 0025: article-writer was given TSK-038, which image-alt-audit already holds (0022).
-- It becomes TSK-039. Same migration so the two stay consistent in one step.
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('gsc-query-opportunities', 'TSK-040', 'A', 'SEO')
ON CONFLICT (task_id) DO NOTHING;

UPDATE tasks SET tracker_id = 'TSK-039' WHERE task_id = 'article-writer' AND tracker_id = 'TSK-038';
