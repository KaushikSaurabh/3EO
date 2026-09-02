# AGENTS.md — for Jules (and any other agent picking up work here)

Read `PRD.md` and `BUILD_PLAN.md` in full before starting anything — they are
the source of truth, not this file. This file is the short version plus the
rules that don't fit in a PR description.

## What this is

A pilot-phase, single-tenant-at-a-time SEO/AEO/GEO ops-automation backend.
Headless: cron-triggered, no meaningful UI in Phase 1–4. See `PRD.md` §1–§6
for the full plausibility/tiering/tooling reasoning — don't re-derive it.

## Rules that apply to every slice

- **TDD, not the GAN generator-evaluator loop.** Write the failing test first,
  then the minimal implementation, then refactor with tests green. This is a
  headless data pipeline — there is no visual-quality dimension for a GAN
  evaluator to score, so don't reach for it here.
- **One task module = one ordered array of named steps**, each
  `(ctx) => Promise<result>`, `ctx = { tenantId, db, logger, usage, clients }`.
  Never read `process.env` or a module-level singleton inside `/packages/tasks`
  — see `packages/tasks/src/gsc-health/index.ts` for the pattern to copy.
- **Auth is a Google service account, not OAuth**, for GSC/GA4. This was a
  deliberate fix, not an oversight — Testing-mode OAuth refresh tokens expire
  every 7 days, which silently breaks the "runs unattended for weeks" success
  bar. Do not reintroduce an OAuth flow for Tier A. See `PRD.md` §8.
- **The idempotency key is deterministic** — derived only from
  `(tenantId, taskId, logicalPeriod, stepName)`, never from a timestamp or run
  ID. See `packages/tasks/src/idempotency.ts`.
- **`metrics` rows are upserts, not appends** — GSC/GA4 data isn't final for
  48–72 hours. Key upserts on `(tenant_id, metric_key, dimensions_hash,
  period_date)`, keep `period_date` (what the data is about) separate from
  `observed_at` (when it was fetched). See `packages/tasks/src/gsc-health/`.
- **Security review is mandatory on every slice** — every one of them touches
  auth, an external API call, and a database write.
- One PR per slice, per the order in `BUILD_PLAN.md` §4. Don't combine slices.

## State of the repo right now

- **Slice 1 (GSC health) is partially built directly in this session**:
  `packages/db` (schema + Kysely client), `packages/integrations`
  (rate-limiter, GSC client), `packages/tasks/src/gsc-health` (task module).
  21 unit/logic tests pass for real (`npx vitest run`, excluding the DB
  integration suite).
- **`packages/db/src/schema.integration.test.ts` is verified — all 4 tests
  pass for real** against a real Postgres via `embedded-postgres` (no Docker,
  no sudo). Confirmed: the migration creates every Phase-1 table, the
  idempotency `UNIQUE` constraint genuinely rejects a duplicate insert
  (`duplicate key value violates unique constraint
  "job_run_steps_idempotency_key_key"`), RLS actually isolates tenants, and
  `pg_try_advisory_lock` genuinely blocks a second concurrent holder. (Run it
  from a normal, non-administrator shell — an elevated shell makes Postgres
  refuse to start, same restriction as refusing to run as root on Linux.)
- Remaining slices (GA4, PSI, sitemap+schema, crawler, remaining Tier A tasks,
  monthly report compile) are not started — see `BUILD_PLAN.md` §4 for the
  order and reasoning behind it.

## Don't re-litigate these (already decided, with reasoning in PRD.md)

- No BullMQ, no Infisical, no GlitchTip/Prometheus, no Open Connector, no
  pre-built SaaS boilerplate — all deliberately deferred to Phase 5. Cron,
  `.env`, log+Slack+heartbeat, and a service account are correct for this
  phase's actual scale. See `PRD.md` §4, §7 for why over-building this once
  already happened and got walked back.
- Hosting is a ~$15/mo Hetzner box, not Oracle Always Free — see `PRD.md` §6.
- `seo-monster` and `crawlseo` were evaluated and rejected as the Tier A
  foundation — build on `googleapis`/`@google-analytics/data` + Crawlee
  directly. See `PRD.md` §11 decisions log.
