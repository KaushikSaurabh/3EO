-- Topic-driven article generation (Johnny, 2026-12-07): in Studio the app suggests topics from what it has
-- learned, the person picks one or types their own, and the app writes the article. The web app never runs a
-- task itself (hard architectural rule), so a person's choice is recorded here as a REQUEST and the runner's
-- `article-writer` task (hourly cadence = every tick) turns requests into draft artifacts.
--
-- Cap: tenants.monthly_article_cap is the number of articles a brand may request per calendar month (UTC).
-- Until subscriptions exist it is a plain per-brand column; a plan table can set it later without changing
-- how the cap is enforced (see requestArticle: row lock + count, so two requests cannot both take the last slot).

ALTER TABLE tenants
  ADD COLUMN monthly_article_cap INTEGER NOT NULL DEFAULT 4 CHECK (monthly_article_cap >= 0);

CREATE TABLE article_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 8 AND 200),
  -- where the topic came from: one the app suggested, or one the person typed
  topic_source TEXT NOT NULL CHECK (topic_source IN ('suggested', 'custom')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'generating', 'done', 'failed', 'cancelled')),
  -- ON DELETE SET NULL: removing a user must not delete the record that an article was asked for
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  -- the draft this request produced; SET NULL keeps the request if the artifact is ever removed
  artifact_id UUID REFERENCES artifacts(id) ON DELETE SET NULL,
  error TEXT
);

-- "what is waiting for this brand" and "how many this month" are the two hot queries
CREATE INDEX article_requests_tenant_status_idx ON article_requests (tenant_id, status, requested_at);

ALTER TABLE article_requests ENABLE ROW LEVEL SECURITY;

-- same policy shape as artifacts (0005): an unset tenant setting filters to zero rows instead of erroring
CREATE POLICY tenant_isolation ON article_requests
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

INSERT INTO tasks (task_id, tracker_id, tier, pillar)
VALUES ('article-writer', 'TSK-038', 'B', 'SEO')
ON CONFLICT (task_id) DO NOTHING;
