# Jules handoff — 7 ready-to-paste session prompts

The `create_session` MCP tool has a schema bug (missing the nested
`source_context` field the real Jules API needs) — paste these directly into
[jules.google.com](https://jules.google.com) against the `3EO` repo instead.
Each is self-contained; `AGENTS.md` at the repo root is read automatically.

Start with **1 (the runner)** — it's the foundational piece. The rest don't
strictly depend on it to be built, but nothing executes end-to-end without it.

---

## 1. apps/runner: resumable cron driver

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first — they are the source of truth. This is the most foundational remaining piece: without it, nothing in the repo actually executes on a schedule yet.

Build `apps/runner` per BUILD_PLAN.md §1/§4 Phase 1: a cron-triggered, RESUMABLE driver (not a fire-and-forget script). On each tick it must:
1. Query `tenant_task_schedules` for rows where `next_run_at <= now()`.
2. For each due (tenant, task) pair, acquire `pg_try_advisory_lock` keyed on the cadence before running — if the lock isn't acquired, skip (an overlapping run is already in flight), never queue a second concurrent execution.
3. Create a `runs` row (status 'running'), then execute the task module's steps in order via `withTenant()` from `packages/db/src/client.ts`, writing/updating `job_run_steps` per step (status, attempts, last_error) using the deterministic idempotency key from `packages/tasks/src/idempotency.ts` — `INSERT ... ON CONFLICT DO NOTHING` on the UNIQUE constraint, so a retried/overlapping attempt is a no-op, not a duplicate.
4. On full completion, mark the `runs` row 'succeeded' or 'failed', update `tenant_task_schedules.last_run_at`/`next_run_at`, and ping a heartbeat URL (healthchecks.io-style — just an env-configured URL, GET request) so silence (box down, cron not firing) is detectable, not just thrown errors.
5. On any step failure: log via a Slack webhook (env-configured URL) — but do NOT let one tenant's failure stop other tenants' due work in the same tick.

Use `packages/tasks/src/gsc-health` as the one existing example of the task-module contract to drive against. TDD per AGENTS.md — no GAN harness, this is headless. Mock the DB/clock/lock in unit tests for the scheduling and lock logic; a real Postgres integration test (pattern to copy: `packages/db/src/schema.integration.test.ts`, using `embedded-postgres`) should verify the advisory-lock-prevents-overlap behavior end to end with two real concurrent invocations. Security review this — it's the piece that will hold DB write access and eventually publish credentials.

One PR. Don't touch the task modules themselves.
```

---

## 2. TSK-002: GSC technical health (coverage/crawl-errors) task module

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first.

Build a new task module for TSK-002 "Run GSC technical health audit (crawl errors, index coverage, broken links)" — this is DISTINCT from the already-built `packages/tasks/src/gsc-health` module, which covers TSK-018 (search-analytics clicks/impressions trend). TSK-002 needs GSC's Coverage/Index Status data (URL Inspection API and/or the sitemaps/coverage report), not search analytics.

Use `packages/tasks/src/gsc-health/index.ts` as the exact pattern to copy: step-array task module (`fetch` then `write`), `ctx = { tenantId, db, logger, usage, clients }`, no `process.env` reads inside the module. Extend `packages/integrations/src/gsc.ts`'s `GscClient` interface (or add a sibling client) with whatever GSC API method(s) are needed for coverage/crawl-error data, routed through the same shared `RateLimiter`.

Coverage/crawl-error findings (broken links, non-indexed pages, coverage issues) are NOT numeric trend data — they belong in the `findings` table (not `metrics`), using the first_seen_at/last_seen_at/resolved_at shape from `0001_init.sql` so "is this improving" is answerable later. Write a pure function (like `toMetricsRows` in gsc-health, but call it `toFindingsRows`) that shapes raw API results into `findings` rows, and test that function directly — same TDD/mocking pattern as `gsc-health/index.test.ts`.

Suggested internal slug: `task_id: "gsc-technical-health"`, `tracker_id: "TSK-002"`. Add the seed row to the `tasks` table via a new migration (`0002_...sql`) alongside `gsc-health`'s `TSK-018` mapping if it isn't already seeded.

One PR. TDD, no GAN harness. Security review — external API call + DB write.
```

---

## 3. TSK-019: GA4 analysis task module

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first.

Build the task module for TSK-019 "Analyze GA4 traffic, behavior & conversions", following `packages/tasks/src/gsc-health/index.ts` exactly as the pattern: step-array (`fetch`/`write`), `ctx`-injected client (`ctx.clients.ga4`, add this to the `StepContext.clients` bag in `packages/tasks/src/types.ts`), no ambient env reads.

Add `packages/integrations/src/ga4.ts`: a real GA4 Data API client (`@google-analytics/data`, `BetaAnalyticsDataClient`) authenticated via the SAME service-account pattern as `gsc.ts` — NOT OAuth (see AGENTS.md / PRD.md §8 on why). Route calls through the shared `RateLimiter`. Fetch core traffic/behavior/conversion metrics (sessions, users, conversions, engagement) for a trailing window per property.

Output goes to `metrics` (numeric trend data, same upsert-on-`period_date` pattern as `gsc-health`, since GA4 also has processing lag — don't assume same-day data is final). Suggested slug: `task_id: "ga4-analysis"`, `tracker_id: "TSK-019"`.

`tenant_properties.provider = 'ga4'` holds the GA4 property ID per tenant — read from there, don't hardcode.

One PR. TDD (mocked GA4 client + DB in unit tests, per `gsc-health/index.test.ts`'s pattern — no live GA4 credentials needed to pass the test suite). No GAN harness. Security review — external API + DB write + credentials.
```

---

## 4. TSK-021: PageSpeed Insights / Core Web Vitals task module

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first.

Build the task module for TSK-021 "Report on Core Web Vitals / PageSpeed scores", following `packages/tasks/src/gsc-health/index.ts` as the pattern. This one is simpler than GSC/GA4 — PSI needs only an API key, no service account, no OAuth at all (per PRD.md §4).

Add `packages/integrations/src/psi.ts`: a plain authenticated `fetch()` wrapper around the PageSpeed Insights API (`https://www.googleapis.com/pagespeedonline/v5/runPagespeed`), taking a URL + API key, returning Core Web Vitals scores (LCP, CLS, INP/FID, performance score). Route through the shared `RateLimiter` — PSI's practical ceiling is ~1 req/s, tighter than GSC/GA4, so this task module will exercise the rate limiter's waiting behavior (see `rate-limiter.test.ts`) more than the others do.

Output to `metrics` (numeric, same upsert-on-`period_date` pattern — CWV field data (CrUX) is a 28-day rolling window, so treat `period_date` as "as of" the fetch date, not a precise single day's measurement; document that distinction in a comment where it isn't obvious). Suggested slug: `task_id: "psi-cwv"`, `tracker_id: "TSK-021"`.

One PR. TDD (mock the fetch call in unit tests — don't hit the real PSI API in the test suite). No GAN harness. Security review lighter here (no credentials beyond a single API key, still DB write) but still required per AGENTS.md's blanket rule.
```

---

## 5. TSK-001 + TSK-009: AI-crawler access audit + sitemap review

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first.

Two small, related task modules, paired in one PR since both are lightweight HTTP/API checks with no real auth complexity:

**TSK-001** "Audit AI crawler access and raw HTML renderability" — fetch `robots.txt` for the tenant's site, check it doesn't block GPTBot/ClaudeBot/PerplexityBot/Google-Extended; fetch the homepage HTML directly (plain `fetch`, no browser) and check it isn't an empty CSR shell (e.g. an empty `<div id="root">` with no server-rendered content) — this is exactly the AEO/GEO rendering-gate check described in PRD.md's origin story. Suggested slug: `task_id: "ai-crawler-audit"`, `tracker_id: "TSK-001"`.

**TSK-009** "Review and resubmit XML sitemap" — use `packages/integrations` (add `sitemap.ts`): fetch the sitemap URL (from `tenant_properties` or a per-tenant config), parse it (`fast-xml-parser` or similar), check for basic hygiene (valid XML, reasonable URL count, no obviously stale/broken entries), and call the GSC Sitemaps API to confirm it's submitted/known to Google (reuse the service-account GSC auth pattern from `packages/integrations/src/gsc.ts`). Suggested slug: `task_id: "sitemap-review"`, `tracker_id: "TSK-009"`.

Both follow the step-array/`ctx` contract from `packages/tasks/src/gsc-health/index.ts`. Findings (missing bots, broken sitemap entries, etc.) go to the `findings` table, not `metrics` — these are pass/fail-style checks, not numeric trends.

One PR covering both. TDD, mocked HTTP/API calls in tests, no GAN harness. Security review — external fetches + DB writes.
```

---

## 6. TSK-004: structured data / schema.org validation task module

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first.

Build the task module for TSK-004 "Validate live structured data against schema.org", following `packages/tasks/src/gsc-health/index.ts` as the pattern.

Fetch the tenant's key page(s) HTML, extract JSON-LD structured-data blocks, and validate them — either against a lightweight open-source schema.org validator library (check npm for a well-maintained one, e.g. something built on the `schema-dts` types or a JSON-LD/schema.org linter; don't hand-roll full schema.org validation from scratch) or against a documented minimal set of required-field checks per schema type actually in use (Organization, Article, FAQPage, etc. — check `DEL-003` "Schema JSON [Deliverable]" in the tracker for what schema types this agency actually produces, so validation targets real usage, not the entire schema.org vocabulary).

Findings (missing required fields, invalid types, malformed JSON-LD) go to the `findings` table, same first_seen/last_seen/resolved shape as the other audit-style tasks. Suggested slug: `task_id: "schema-validation"`, `tracker_id: "TSK-004"`.

One PR. TDD — unit test the validation logic directly with sample JSON-LD fixtures (valid and deliberately broken), not by fetching a live page. No GAN harness. Security review — external fetch + DB write; also sanitize/validate the fetched HTML before parsing (untrusted external content).
```

---

## 7. TSK-024 + DEL-005: monthly report + audit report deliverables

```
Read AGENTS.md, PRD.md, and BUILD_PLAN.md fully first — pay particular attention to PRD.md §3 and BUILD_PLAN.md's data-model section on how deliverables (DEL-*) differ from tasks (TSK-*): **tasks fetch from APIs and write facts to `metrics`/`findings`; deliverables READ already-written facts and compose them — they must not re-fetch from source APIs.** This is a deliberate, load-bearing distinction from earlier design review — don't build these as fetch-and-write task modules.

Build two deliverable modules once the other Tier A task modules exist and are writing to `metrics`/`findings` (this PR can still land first with modules that query whatever `metrics`/`findings` rows exist at run time — it doesn't need to wait, but won't produce a *complete* report until the other sessions' PRs are merged too):

**TSK-024** "Generate monthly SEO/AEO/GEO performance reports" — query `metrics` for the tenant's trailing period across all task types, compose a summary (trend deltas, headline numbers).

**DEL-005** "Audit Report [Deliverable]" — query `findings` for the tenant's Monitor & Audit phase tasks (TSK-001, TSK-002, TSK-004, TSK-009 once those exist), compose a findings summary grouped by severity/first-seen.

Both write their composed output to the `artifacts` table (`tenant_id, run_id, kind, period_start, period_end, storage_ref, generated_at`) — `storage_ref` can be a JSON blob stored inline for now (Phase 1 has no object storage yet) or a simple file path under a configurable output directory; don't over-build this, a generated report has nowhere else to live per the data model and that's the only requirement here.

One PR. TDD — test the composition/query logic against a seeded `metrics`/`findings` fixture (real Postgres via `embedded-postgres`, pattern in `packages/db/src/schema.integration.test.ts`, OR mocked DB for pure unit tests of the composition logic — your call, but at least one level must prove the "reads, doesn't fetch" contract holds). No GAN harness. Security review lighter here (no external API calls) but still required per AGENTS.md.
```
