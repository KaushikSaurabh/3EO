-- Seed row for backlink-list (Tier C, DataForSEO). Closes DEL-004 from
-- the WE-Viral tracker's Deliverables section - backlink-audit only
-- ever wrote one aggregate summary row per tenant per day; this fetches
-- the actual list of individual backlinks via a separate paid DataForSEO
-- call (/backlinks/backlinks/live) and stores it as a plain data
-- artifact (kind: backlink_list).
INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('backlink-list', 'DEL-004', 'C', 'GEO')
ON CONFLICT (task_id) DO NOTHING;
