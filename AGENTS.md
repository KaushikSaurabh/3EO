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

- **All 10 Tier A task modules plus the DEL-005 audit-report compiler are
  built, unit-tested, and registered** in
  `apps/runner/src/registry.ts` — that file is the living source of truth for
  what's built and wired; don't trust this paragraph's own list once it ages,
  check the registry directly.
- **The local-dev pieces are also built**: a persistent local dev DB
  (`packages/db/src/dev-db.ts`), a self-rescheduling runner loop
  (`apps/runner/src/loop.ts`), a status page (`apps/status`), real
  GSC/GA4/PSI/crawler client wiring with graceful degradation when
  credentials are absent (`apps/runner/src/clients.ts`), and an idempotent
  demo-data seed script (`packages/db/src/seed.ts`, `npm run db:seed`).
- **Full test suite passes clean**: `npm test` runs a `pretest` hook
  (`scripts/kill-stray-test-pg.mjs`) that kills any stray process still
  bound to a known embedded-postgres test port before vitest starts — a
  prior hung run can otherwise leave `postgres.exe` squatting on a port and
  make the next run's `beforeAll` hang the full timeout. If you add a new
  `*.integration.test.ts` (or any suite calling `startTestDb()`), add its
  port to `TEST_PORTS` in that script.
- **What's not done, and why it isn't code work**: Phase 1 per
  `BUILD_PLAN.md` §5 means "ran unattended against a real client for three
  consecutive weeks" — not "the modules exist." That needs real GSC/GA4
  service-account credentials and a PSI key (not provisioned in this
  environment yet) and calendar time, not another PR.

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
