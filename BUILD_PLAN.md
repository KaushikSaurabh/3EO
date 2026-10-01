# Build Plan — Technical, Deployment, Schedule

Status: Draft v3 · 2026-09-02 · Companion to `PRD.md` (read that first, especially §4–§8 and §13 — this doc assumes the pilot/external split and the adversarial-review fixes explained there) and to `UI_PRODUCTIZATION_PLAN.md` (client-facing UI/IA, OSS feature-research scope, and the in-progress AI-citation data-source evaluation — read its own "Current status" section first when resuming)

Rendered version: `docs/build-plan.html`

## 1. Repo / module layout

Modular monolith, sized for the pilot phase first — external-phase pieces (queue, token broker, secrets platform) are named as upgrade targets, not built now.

```
/apps
  /web        Pilot: internal status page, reads tables only — never invokes a
              task module directly (that boundary must hold from day one, or
              Phase 5's web/worker split becomes a rewrite instead of a swap).
              No pre-built SaaS boilerplate — hand-rolled NextAuth+Stripe only
              gets added in Phase 5, once there's an actual signup flow. Grafting
              a boilerplate's own Prisma schema onto this file's data model
              earlier would be an undisclosed rewrite, not a foundation.
  /runner     Pilot: a cron-triggered, RESUMABLE driver — not a fire-and-forget
              script. On each tick: find incomplete steps for the current
              logical period (via job_run_steps) and execute them, per-step
              try/catch, write attempts/last_error, move on. Wrapped in
              pg_try_advisory_lock(cadence) so an overlapping run cannot start
              while one is in flight. Becomes a BullMQ worker in Phase 5,
              executing the exact same step contract — see /packages/tasks.
/packages
  /db         Postgres schema + migrations + typed client. Row-level security
              policies enabled from day one (cheap now; auditing every query
              for a missing tenant_id filter later is not).
  /tasks      One module per tracker task (TSK-001…024, DEL-001…005), each
              exporting an ORDERED ARRAY OF NAMED STEPS — not a single
              fetch→normalize→write function. This is what lets Phase 5's
              BullMQ Flow Producer schedule steps as independent DAG nodes
              without rewriting the module, and it's exactly what the pilot's
              resumable runner needs anyway (resume from the failed step, not
              the start of the task).
                Signature: each step is `(ctx) => Promise<StepResult>` where
                `ctx = { tenantId, credentials, db, logger, usage }`. No
                `process.env` or module-level DB singleton reads inside this
                package — ambient state works with one grant and one database,
                and breaks silently the moment credentials become per-tenant.
              TASKS (TSK-*) fetch from an API and write to `metrics`/`findings`.
              DELIVERABLES (DEL-*) read already-written `metrics`/`findings`
              rows and compose them — they do not re-fetch from source APIs.
              Modules are keyed by a stable internal slug, with `tasks.task_id`
              as a mapping column to the tracker's TSK-ID — the tracker is a
              business artifact that gets renumbered; a filename shouldn't be.
  /integrations
    gsc.ts / ga4.ts                     official Google Node libraries
                                         (googleapis/@googleapis/searchconsole,
                                         @google-analytics/data), authenticated
                                         via a service account — no OAuth, no
                                         token expiry, no consent screen
    psi.ts                              plain authenticated fetch + API key
    sitemap.ts                          robots-parser + a small XML parser
    crawler.ts                          Crawlee as the crawl engine, SEO-specific
                                         checks (titles/canonicals/headings)
                                         written on top — puneetindersingh/
                                         open-seo-crawler's MIT source is a
                                         reference to read, not a dependency
    dataforseo.ts                       Standard queue by default in code
    elmo.ts                             own database (not just schema), own
                                         per-provider API keys so usage_ledger
                                         records Elmo's real cost, not our
                                         estimate of it (verify in Phase 0
                                         whether Elmo's own API returns
                                         per-call cost; if not, the dedicated
                                         keys are how we get a clean number
                                         from each provider's own dashboard)
    llm.ts                              Claude wrapper + ai_tell_lint gate,
                                         with a defined failure path: capped
                                         regeneration attempts, then a
                                         `lint_failed` status surfaced to a
                                         human with attempt count + lint output
                                         persisted on `drafts`
    rate-limiter.ts                     a SHARED limiter + backoff used by
                                         every integration above — GSC, PSI
                                         (~1 req/s practical), and GA4 all have
                                         real per-minute/per-day quotas that a
                                         sequential per-client loop can burst
                                         into; this lives once here, not
                                         reimplemented per task module
/infra
  docker-compose.pilot.yml    Phases 1–3: web (internal), runner, Postgres.
  docker-compose.external.yml Phase 5+: adds Redis+BullMQ, Open Connector,
                               Infisical, GlitchTip, Prometheus/Grafana.
.github/workflows/deploy.yml  Builds and pushes to GHCR on merge, from Phase 0 —
                               the pilot box only ever runs `docker compose
                               pull && up -d`, never builds the image itself.
```

## 2. Data model

Reworked from v2 after adversarial review found the original set couldn't actually run Phase 1 (no property-mapping table) and had nowhere to store results (the actual product value). Grouped by when each table is needed.

### Built in Phase 1 — the pilot's real foundation

| Table | Key columns | Purpose |
|---|---|---|
| `tenants` | id, name, created_at | one row per client — `plan_tier` is **not** added here; it's billing vocabulary with no billing system yet, a tell that the model was drifting toward Phase 5 |
| `tenant_properties` | tenant_id, provider, property_type, property_id, verified_at | **replaces v2's `oauth_grants`.** What Phase 1 actually needs: which GSC site URL, GA4 property ID, GBP location ID belongs to which tenant. `oauth_grants` was modeling a grant that doesn't exist yet in the pilot — this is a property-access mapping, a different and permanent concept |
| `tasks` | task_id, tier, pillar | static, seeded from the tracker. No `cadence` column here — see `tenant_task_schedules` |
| `tenant_task_schedules` | tenant_id, task_id, cadence, timezone, next_run_at, last_run_at | **replaces cadence-in-crontab.** A crontab can't express per-tenant cadences or timezones (needed even in the pilot if clients aren't all in the same timezone as the box), and Phase 5 needs this to vary by plan tier. Cron fires a dumb tick every N minutes that asks this table what's due — Phase 5 changes the tick source, not the scheduling model |
| `runs` | id, tenant_id, cadence, trigger, status, started_at, finished_at | **new — the parent row `job_run_steps` was missing.** Without it, "did last night's run for client X succeed" requires aggregating steps every time, and there's nowhere to hang run-level status or trigger source |
| `job_run_steps` | tenant_id, run_id, task_id, step_name, status, idempotency_key, attempts, last_error | `idempotency_key` is a DB **`UNIQUE` constraint**, not just a column — enforced via `INSERT … ON CONFLICT`, not application-level check-then-write. Derived deterministically from `(tenant_id, task_id, logical_period, step_name)` — never from a run's start time, or a retry mints a new key and the constraint stops preventing anything |
| `metrics` | tenant_id, task_id, run_id, metric_key, dimensions (jsonb), value (numeric, sufficient precision), period_date, observed_at | **new — this was the real gap.** Long-format fact table for every numeric Tier A output (GSC clicks/impressions, CWV scores, etc.). `UNIQUE(tenant_id, metric_key, dimensions_hash, period_date)` with **upsert on re-fetch** — GSC data isn't final for 48–72 hours and GA4 has its own lag, so a naive append-only insert permanently bakes in provisional numbers. `period_date` (what day the data is about) and `observed_at` (when we fetched it) must both exist from migration one; retrofitting the distinction later means discarding history. Each run re-fetches a trailing window (~5 days), not just yesterday |
| `findings` | tenant_id, task_id, run_id, finding_type, severity, entity_url, detail (jsonb), first_seen_at, last_seen_at, resolved_at | **new** — for non-numeric outputs (broken links, missing alt text, schema errors). The first/last-seen/resolved shape is what makes "is this improving?" answerable and what feeds Tier B's drafting queue later. One row per run would be noise, not a trend |
| `artifacts` | tenant_id, run_id, kind, period_start, period_end, storage_ref, generated_at | **new** — a generated monthly report (a `DEL-*` output) has nowhere to live otherwise; it isn't a `draft` since nothing about it is pending approval |
| `drafts` | tenant_id, task_id, content, ai_tell_lint_result, lint_attempts, status | Tier B, Phase 2. `status` includes `lint_failed` as a terminal state, not just `pending_approval`/`approved` |
| `usage_ledger` | tenant_id, source, cost_usd (numeric with real decimal precision — DataForSEO costs run in fractions of a cent; a naive `numeric(10,2)` rounds them to zero and quietly invalidates the whole point of this table), timestamp | starts recording from Phase 3's first Tier C call |

### Built in Phase 4 — do not migrate these earlier

| Table | Key columns | Purpose |
|---|---|---|
| `publish_tokens` | tenant_id, content_id, target_platform, target_account_id, **token_hash** (not raw token), consumed_at, expires_at | the publish-safety design, PRD §9. Hashed because a DB read or backup leak shouldn't hand out a live credential |
| `publish_audit_log` | tenant_id, content_id, actor, timestamp, result | immutable **enforced at the DB level** — no `UPDATE`/`DELETE` grant on the table's role, not just a naming convention |

### Built in Phase 5 — real multi-tenant grants replace the pilot's mapping

| Table | Key columns | Purpose |
|---|---|---|
| `oauth_grants` | tenant_id, scope, granted_at, connector_ref | now a real record of a per-tenant consent grant via Open Connector — a fundamentally different cardinality than the pilot's single shared service account, which is exactly why it wasn't built in Phase 1 |

## 3. Deployment topology

**Superseded for Phase 5 (2026-09-27):** the "External (Phase 5+)" hosting plan below —
two self-managed hosts running web/worker/Postgres/Redis/etc. — reflects the original v3
draft's thinking, before the productization work in `UI_PRODUCTIZATION_PLAN.md` §9 locked
**Railway** as the actual deployment platform for both the client-facing app and (later)
the runner tick, after a full evidence-based comparison against Vercel/Cloudflare/AWS/
Azure/Oracle/raw-VPS/Fly.io. Read that section for the real decision and reasoning — the
"Host A: 8 vCPU/16GB" plan below is historical context, not the live plan. Postgres already
lives on Supabase (unrelated to this section, decided separately, still current).

**Pilot (Phases 1–3) — one box, chosen deliberately, not by default.**
- **Host**: a ~$15/mo **Hetzner** box, not Oracle Always Free — see PRD §6 for why Oracle's free capacity actively undermines the pilot's own reliability-proof purpose (an unattended box that can vanish for reasons outside the code makes every failure ambiguous). Runs Postgres, the status page, and the resumable cron runner.
- **CI/CD from day one**: GitHub Actions builds and pushes to GHCR on merge; the box only pulls and restarts. Building a Next.js image directly on a small ARM/x86 box is slower and more failure-prone than a free CI build — treating this as "less ops to skip" was backwards.
- **Backup**: nightly `pg_dump`, encrypted, to **Cloudflare R2**'s free 10GB tier — zero egress fees unconditionally, unlike Backblaze B2's 3x-stored-data cap, which a repeated restore-*test* workflow can plausibly exceed.
- **Dead-man's-switch**: a free heartbeat ping (healthchecks.io or cronitor) fired on successful completion of each cadence run, alerting on *absence*. The Slack webhook only fires when code throws; if the box reboots or a container silently dies, nothing throws, and the phase's own success bar ("ran unattended, nothing silently broke") would be violated without anyone knowing.
- **Reverse proxy / SSL**: Caddy if the status page is exposed at all — otherwise SSH tunnel/VPN only.
- **Oracle Always Free**: pursued opportunistically only — a decoupled retry script rotating availability domains, never a dependency anything is scheduled against. If it lands, it becomes a free second environment later; if not, nothing was blocked.

**External (Phase 5+) — two hosts, real CI/CD, real auth.**
- **Host A**: ~8 vCPU/16GB — web, worker, Postgres, Redis, Open Connector, Infisical, GlitchTip, Prometheus/Grafana, WAL-G.
- **Host B**: not currently planned — v1's OpenReplay-driven second host was cut; a future feature needing dedicated infra gets evaluated then.
- Public auth/billing hand-rolled (NextAuth + Stripe) against the same `/packages/db` schema, not a boilerplate's own — see §1.
- Staging environment added here, not before — nothing it protects exists until a stranger's Google account is in play.
- Recommend treating Phase 5 as two sub-phases in sequence — stand up and soak the six unfamiliar services (queue, token broker, secrets platform, observability) before opening public onboarding on top of them, rather than shipping both at once.

## 4. Development phases

Sized in relative effort, not calendar dates. Phase 1 is larger than v2 implied — the property mapping, resumable runner, idempotency, and metrics model are the bulk of the real work and land before a single task module is useful; budget it as roughly two-thirds of total pilot build effort, not "10 modules, done."

### Phase 0 — Prep
- Set up a Google Cloud service account; add it as a Viewer on each pilot client's GSC and GA4 properties; provision a PSI API key. **No OAuth setup, no verification submission** — Tier A needs neither.
- Provision the Hetzner box; set up GitHub Actions → GHCR.
- Verify whether Elmo returns per-call provider cost data (informs whether it needs dedicated per-provider API keys later in Phase 3).
- **Size: S.**

### Phase 1 — Tier A MVP, on the pilot stack
- Data model + migrations: `tenants`, `tenant_properties`, `tasks`, `tenant_task_schedules`, `runs`, `job_run_steps` (with the `UNIQUE` idempotency constraint), `metrics`, `findings`, `usage_ledger`. RLS policies enabled from the first migration.
- `/packages/integrations`: `gsc.ts`, `ga4.ts` (service-account auth), `psi.ts`, `sitemap.ts`, `crawler.ts` (Crawlee-based), `rate-limiter.ts` (shared).
- The resumable cron runner: advisory lock, per-step try/catch into `job_run_steps`, heartbeat ping on completion.
- The 10 Tier A task modules, each a step array against the `ctx` contract, writing to `metrics`/`findings`.
- A minimal internal status page reading tables only.
- **Deploy against 1–3 of our own real clients, run for real weeks before Phase 2.** The actual test of whether the pipeline is trustworthy.
- **Size: L**, and the largest phase by a real margin — see the note above.

### Phase 2 — Tier B (assisted drafting)
- Claude API integration via `llm.ts`; `ai_tell_lint` as a hard gate with the defined failure path (capped retries → `lint_failed`).
- `artifacts` table wired for the first `DEL-*` deliverable modules, which read `metrics`/`findings` rather than re-fetching.
- Approve UI — still internal-only.
- **Size: M.**

### Phase 3 — Tier C
- DataForSEO integration, Standard queue as the code default.
- Elmo deployed on its **own database** (not schema) with its own per-provider API keys.
- `usage_ledger` writes from the first call, with real decimal precision — validates PRD §10's estimate against reality, including whether Elmo's own cost figure needed the dedicated-keys workaround decided in Phase 0.
- **DataForSEO stays in sandbox mode (`DATAFORSEO_SANDBOX=true`) through the rest of the pilot** (Johnny's call, 2026-09-26) — already proven against the sandbox's real endpoint shape; flipping to live, real-spend data is deliberately deferred until commercial launch, not a readiness gap.
- **Size: M.**

### Phase 4 — moved. See "Extension 1" below.
Originally "Publish safety," slotted here between Phase 3 and Phase 5. **Johnny's call, 2026-09-25:** the whole "publish on behalf of a client" scope is too wide and too speculative to lock down before the core app is actually built — pulled out of the sequential phase order entirely and deferred to Extension 1, positioned *after* Phase 5, not before it. Phase 5 no longer waits on it.

### Phase 5 — External productization (only after Phases 1–3 have run against real clients)
- Sub-phase A: **nothing below is committed** (Johnny's call, 2026-09-26 — every item here still needs its own discussion and weighing before being locked, this list is a candidate set from the original plan, not a decision). Candidates: Open Connector, real `oauth_grants`, BullMQ (same step-array task contract, now scheduled as Flow Producer DAGs), Infisical, GlitchTip/Prometheus/Grafana, WAL-G.
- Sub-phase B: Google OAuth verification, hand-rolled public auth/Stripe billing, staging environment, multi-tenant onboarding + billing model — scope deferred until the relevant UI/product discussions (Johnny's call, 2026-09-26), not designed yet.
- **`apps/status` stays internal-only permanently** (Johnny's call, 2026-09-26) — it does not evolve into the client-facing product surface. Whatever Phase 5's client-facing UI turns out to be, it is a separate build, not `apps/status` extended outward.
- **Size: L**, deliberately split into two soak-then-open steps rather than one simultaneous risk surface.

## 4b. Extension 1 — Publish safety & a 3EO-owned CMS (post-Phase-5, deliberately deferred)

Not part of the sequential phase plan above — scoped here so the design work already done isn't lost, but explicitly **not built until "the app" (Phases 1–5) is live and proven.** Johnny's call, 2026-09-25.

**Why it moved:** the original design (PRD §9) assumed publishing *into* each client's own existing CMS — concretely, a GitHub Contents-API commit opening a PR against `edunews.today`'s `main` (Keystatic). That target integration was scoped once and pulled back the same session it was designed ("I just want writing drafts, not wire their publishing," 2026-09-18) — a sign the per-client-CMS-integration shape itself was the wrong scope, not just premature.

**New direction (added 2026-09-25):** instead of integrating with each client's existing CMS one-by-one, build a parallel, barebone CMS that 3EO itself owns and hosts as the publish target. A client points DNS at it (e.g. a CNAME/subdomain onto 3EO-hosted content) rather than 3EO needing bespoke per-client CMS/API integration for every new client. Exact mechanism (how DNS delegation works, how content actually renders/serves, how a client customizes their instance) is **explicitly undecided** — logistics get worked out when this Extension is actually built, not now.

**What carries over unchanged from the original Phase 4 design (PRD §9)** — the safety *mechanism*, not its target: bound hashed publish token (short TTL, single-use), human-visible tenant-named confirm, server-side three-way tenant assertion immediately before the write, a per-tenant daily publish cap, and a DB-enforced immutable `publish_audit_log` (no `UPDATE`/`DELETE` grant, not just convention). First rollout is still a canary: one real, consenting, low-risk client, human-double-checked on the first several publishes.

**UI treatment while unbuilt** (Johnny's call, 2026-09-26): whatever client-facing product UI Phase 5 builds should still show this feature as a visible, disabled "coming soon" surface — greyed out, not simply absent — rather than omitting it entirely. Sets real expectation with clients without needing the feature to exist yet.

## 4c. Extension 2 — Feature backlog from OSS/competitor research (mostly built — see 2026-10-01 update)

Same deliberate-deferral shape as Extension 1 originally: real, scoped candidates, greyed/coming-soon in the UI rather than omitted. Sourced from researching 7 real OSS AI-visibility/AEO/GEO tools (GetCito, Canonry, Gego, Lettertrace, OpenGEO Platform, geo-aeo-tracker, Genwolf) plus GSC/GA4/Elmo's own precedent — full detail, per-item sourcing, and status lives in **`UI_PRODUCTIZATION_PLAN.md` §5**, mirrored into `3EO_Progress_vs_Plan.xlsx`'s **"Feature Backlog (ideas)"** sheet (renamed from "Feature Backlog (OSS Research)") and the **Tasks**/**Platform Infrastructure** sheets so it's visible from the tracker, not just one planning doc.

**Updated 2026-10-01**: the "nav lock" this was originally scoped to wait on no longer exists — see `UI_PRODUCTIZATION_PLAN.md` §Current status item 7 (the original nav/IA lock was rejected and replaced by a fresh Codex-led design pass). That didn't block this backend work, by design (§5's "running in parallel with UI/IA discussion"): **11 Jules sessions fired 2026-09-27 against this backlog are all merged** (Opportunities view's data path, Query Fan-out, Persona Fan-Out, Competitor Battlecards, composite health score, custom explore/pivot query primitive, plus 5 existing-feature improvements — llms.txt audit, BLUF density, drift alerts, geo-scoped visibility/competitor-detection, Copilot+Grok CDP coverage). Independently re-verified 2026-10-01 against real GitHub PR state and a real local test run, not just session self-reports. Server-log-based AI-crawler verification was researched (real Canonry precedent, a generic push-endpoint alternative) and **decided against 2026-10-01** — too much onboarding complexity for the claim-strength gain; `ai-crawler-audit` stays permission-only by design. Agent-first/MCP data access and PostHog behavioral analytics remain deliberately deferred per Johnny's standing calls.

## 5. What "done" means

Not "the code exists" — "it ran unattended against a real client for real weeks and nothing silently broke, including nothing that simply stopped happening without an alert." Phase 1 isn't done when the last Tier A module is written; it's done when a report shipped correctly, unattended, for three consecutive weeks, with the heartbeat confirming the runner never silently stopped. Same bar every phase after — the standard this whole plan holds every OSS tool claim to, applied to our own code and our own scoping decisions alike.
