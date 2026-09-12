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
- **Never call `withTenant()` inside a step's own `run()`.** `ctx.db` passed
  into every step IS ALREADY the tenant-scoped transaction the runner opened
  for that exact step (see `runner.ts`'s `step.run(stepCtx, ...)` call,
  itself wrapped in `withTenant`) — use `ctx.db` directly for every query.
  Calling `withTenant(ctx.db, ...)` again tries to open a transaction on an
  object that's already one; Kysely correctly throws ("calling the
  transaction method for a Transaction is not supported"). This shipped
  undetected in three merged task modules because their unit tests mocked
  `withTenant` as a no-op passthrough (`vi.fn(async (_db, _t, fn) => fn(_db))`)
  — a mock that can never exercise the real rejection. If a step's test needs
  to mock `@3eo/db`, mock the actual query builder on `ctx.db`, not
  `withTenant` — the module should never import it at all.
- **A GSC/API site identifier is not a fetchable URL, and never assume they're
  interchangeable.** `sc-domain:example.com` (a domain property) is correct
  for GSC API calls and rejected by everything else — PSI, a raw `fetch()`,
  the crawler, even GSC's own sitemaps endpoint if you trailing-slash it.
  Real crawlable URLs live in a separate `tenant_properties` row
  (`provider: "site", property_type: "base_url"`) — see
  `apps/runner/src/registry.ts`'s `requireBaseUrl()` helper. Any new task
  that fetches/crawls the site reads that, not `gsc/site_url`.
- **A caught error's fallback value must never be indistinguishable from a
  genuine clean result.** A `try { checkThing() } catch { /* leave default */ }`
  pattern that defaults to the SAME shape as "checked, found nothing wrong"
  is a silent false-positive waiting to happen — it shipped once
  (`ai-crawler-audit` reported "all checks passed" when both its fetches had
  actually thrown). Track fetch/check success separately from the result,
  and record a failure as its own finding, not a quiet default.
- **`env.SOME_VAR ?? default` is wrong wherever `.env`/`.env.example` ships
  the key present-but-empty (`SOME_VAR=`), which is exactly how
  `LLM_PROVIDER_ORDER`/`LLM_MODEL_*`/`LLM_ROUTER_POLICY` are templated.**
  `??` only falls back on `null`/`undefined`, not `""` - an empty-string env
  var silently reaches the real logic and either empties an array
  (`LLM_PROVIDER_ORDER` -> the whole LLM router disabled, `llm not
  configured`, even with real provider keys set) or ships an empty model id
  to a real API call. Use `||` for these, or an explicit `=== ""` check.
  Shipped in `apps/runner/src/clients.ts` and `packages/integrations/src/
  llm.ts`, found 2026-09-12 by actually running `blog-post-draft`, fixed in
  both places.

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
- **Credentials are provisioned and a real client is live**: a Google
  service account with GSC + GA4 access and a PSI/CrUX API key are wired via
  `.env` (gitignored — never commit real values), and `db:seed` seeds a real
  demo tenant (`edunews.today`) rather than only a placeholder. The pipeline
  has completed real, fresh (not idempotency-cached) ticks against it with
  9/9 tasks succeeding on consecutive days — the code is proven correct, not
  just unit-tested.
- **What's not done, and why it isn't code work**: Phase 1 per
  `BUILD_PLAN.md` §5 means "ran unattended for three consecutive weeks" — a
  laptop that sleeps/shuts down doesn't count, no matter how many clean runs
  it produces while awake. That needs an always-on host (Hetzner, still
  deliberately deferred) and calendar time, not another PR.
- **All 11 registered tasks are actually scheduled**, including
  `monthly-report`/`audit-report` — built and registered since the first
  Jules batch but never scheduled until real credentials existed to
  meaningfully exercise them. "Registered in `registry.ts`" and "actually
  runs" are different claims; verify a task has a `tenant_task_schedules`
  row (see `packages/db/src/seed.ts`) before considering it exercised, not
  just registered.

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
