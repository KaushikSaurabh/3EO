# Build Plan — Technical, Deployment, Schedule

Status: Draft v2 · 2026-09-02 · Companion to `PRD.md` (read that first, especially §4 and §7 — this doc assumes the pilot/external split explained there)

Rendered version: `docs/build-plan.html`

## 1. Repo / module layout

Modular monolith, sized for the pilot phase first — the external-phase pieces (queue, token broker, secrets platform) are named as upgrade targets, not built now.

```
/apps
  /web        Next.js app — pilot phase: an internal status page for our own team, no
              public auth, no billing. Becomes the SaaS boilerplate's full shell only
              in Phase 5.
  /runner     Pilot phase: a cron-triggered script, one invocation per cadence, looping
              over active (pilot) clients. Becomes a BullMQ worker only when cron
              demonstrably can't keep up (see PRD §11.9 — needs a real trigger number).
/packages
  /db         Postgres schema + migrations + typed client, shared by web and runner.
              Unchanged whether the scheduler is cron or BullMQ — this boundary is
              deliberately scheduler-agnostic.
  /tasks      One module per tracker task (TSK-001…024, DEL-001…005) — pure functions:
              fetch → normalize → write. Each independently testable and schedulable,
              matching the tracker's own task boundaries 1:1. This is the part that
              doesn't change shape between pilot and external phases.
  /integrations
    gsc.ts / ga4.ts / psi.ts / gbp.ts   thin wrappers over official Google APIs, using
                                         the existing Google Workspace OAuth grant in
                                         the pilot phase — no Open Connector yet
    dataforseo.ts                       Standard-queue-by-default in code, not a
                                         config flag someone can leave on Live
    elmo.ts                             calls Elmo's REST API (Phase 3)
    llm.ts                              Claude wrapper + ai_tell_lint gate baked in —
                                         a draft cannot reach `pending_approval`
                                         without passing lint (Phase 2)
/infra
  docker-compose.pilot.yml    Phases 1–3: web (internal), runner, Postgres. That's it.
  docker-compose.external.yml Phase 5+: adds Redis+BullMQ, Open Connector, Infisical,
                               GlitchTip, Prometheus/Grafana — written when Phase 5
                               starts, not before
```

Every task module mapping 1:1 to a tracker row is deliberate — it keeps the tracker Johnny actually reasons about and the code in permanent lockstep. Adding a task to the tracker means adding one file here, not touching a shared monolith. This part of the design doesn't change between pilot and external phases; only what invokes the task modules does.

## 2. Data model (core tables — built once, used by both phases)

| Table | Key columns | Purpose |
|---|---|---|
| `tenants` | id, name, plan_tier, created_at | one row per client — a handful in the pilot, more later |
| `oauth_grants` | tenant_id, scope, granted_at, source | pilot phase: records which of the existing Google Workspace grant's scopes cover which client's properties. Becomes a real multi-tenant broker record only in Phase 5 |
| `tasks` | task_id, tier, pillar, cadence | static reference, seeded from the tracker |
| `job_run_steps` | tenant_id, cadence_run_id, task_id, step_name, status, idempotency_key, result_ref, attempts, last_error | the idempotency layer — built once, used whether the caller is a cron loop or a BullMQ worker |
| `drafts` | tenant_id, task_id, run_id, content, ai_tell_lint_result, status | Tier B output, Phase 2 |
| `publish_tokens` | tenant_id, content_id, target_platform, target_account_id, token, consumed_at, expires_at | the publish-safety design, Phase 4 |
| `publish_audit_log` | tenant_id, content_id, actor, timestamp, result | immutable, Phase 4 |
| `usage_ledger` | tenant_id, source (dataforseo/llm/elmo), cost_usd, timestamp | starts recording from Phase 3's first Tier C call — this is what turns PRD §10's estimate into a measured number |

`job_run_steps` is worth building correctly from Phase 1 even though cron doesn't strictly need it yet — it's the one piece of the "external" design that's cheap to build right the first time and expensive to retrofit once real task history depends on it.

## 3. Deployment topology

**Pilot (Phases 1–3): one box.**
- **Host**: Oracle Cloud Always Free, `VM.Standard.A1.Flex`, 2 OCPU / 12GB RAM (Oracle cut this from 4/24 in June 2026 with no announcement — still genuinely free forever, just smaller than older guides describe). Runs Postgres, the internal web status page, and the cron runner. Comfortably fits at this scale.
- **Backup**: nightly `pg_dump`, encrypted, pushed to Backblaze B2's free 10GB tier. No restore-test automation yet at this data volume — a manual restore check monthly is enough until Phase 5's WAL-G setup replaces this.
- **Reverse proxy / SSL**: Caddy, automatic Let's Encrypt, if the internal status page is exposed at all — otherwise it can sit behind SSH tunnel/VPN only, since there are no external users.
- **Fallback if Oracle capacity isn't available or terms change again**: a ~$15/mo Hetzner CX-class box. This is the actual "ultimate bottleneck" trigger for infrastructure spend, not a number picked in advance.
- **No CI/CD pipeline required yet** — a small team pushing to one box directly (`git pull && docker compose up -d --build`) is the right amount of process at this scale. Add GitHub Actions when the team or deploy frequency grows enough that manual deploys become the bottleneck.

**External (Phase 5+): two hosts, real CI/CD.**
- **Host A** (app): Docker Compose, ~8 vCPU/16GB — web, worker, Postgres, Redis, Open Connector, Infisical, GlitchTip, Prometheus/Grafana, WAL-G cron.
- **Host B**: not currently planned — the OpenReplay-driven second host from v1 of this plan was cut (PRD §7); if a future feature genuinely needs its own dedicated infrastructure, it gets evaluated then, not carried forward speculatively.
- **CI/CD**: GitHub Actions — lint/typecheck/test on PR, deploy on merge. Still no blue-green/canary infra — a bad deploy at Phase 5 affects a small number of newly-signed-up clients, not a stranger at scale; add staged rollouts once client count justifies it.
- **Staging environment**: added here, not before — Phase 1–4 has no stranger's Google account in play, so there's nothing a staging environment protects that internal testing doesn't already cover.

## 4. Development phases

Sized in relative effort, not calendar dates — this is an agency-generalist team, not a dedicated eng team.

### Phase 0 — Prep
- Resolve the Tier A bundler pick (`seo-monster` vs `crawlseo`) — blocks Phase 1.
- Provision the one Oracle Always Free box; confirm the existing Google Workspace OAuth grant covers the pilot clients' GSC/GA4/GBP properties (add them as Test Users if not already).
- **No Google OAuth verification work starts here** — deferred to Phase 5, where a public consent screen actually exists to verify.
- **Size: S.**

### Phase 1 — Tier A MVP, on the pilot stack
- Data model + migrations: `tenants`, `oauth_grants`, `tasks`, `job_run_steps`.
- Google API integrations using the existing OAuth grant — no token broker.
- Cron runner: one scheduled invocation per cadence, looping over pilot clients, writing `job_run_steps`.
- The 10 Tier A task modules; a minimal internal status page — no Approve/Publish UI, nothing to approve yet.
- **Deploy against 1–3 of our own real clients, run for real weeks before Phase 2.** This is the actual test of whether the pipeline is trustworthy — and, per PRD §4, the whole phase costs $0 in infrastructure.
- **Size: L** — the bulk of the real engineering work; everything after is a smaller increment on a proven foundation.

### Phase 2 — Tier B (assisted drafting)
- Claude API integration; `ai_tell_lint` as a hard gate before any draft reaches `pending_approval`.
- Approve UI, one click — still internal-only, no client-facing login.
- **Size: M.**

### Phase 3 — Tier C
- DataForSEO integration, Standard queue as the code default.
- Elmo deployed (own Postgres schema, same box), integrated for AI-citation tracking.
- `usage_ledger` writes from the first call — validates PRD §10's estimate against reality.
- **Size: M** — smaller than v1's Phase 3, since OpenReplay's own deployment is no longer part of it.

### Phase 4 — Publish safety
- Build the bound-token + tenant-named-confirm + three-way-assertion design from PRD §9, for real, for the first time — this is the first phase where the app writes to a live external account at all.
- Still our own clients — no retainer-tier external client yet, no incremental OAuth upgrade flow needed (the existing grant already has whatever scope it needs, since it's our own accounts).
- **Canary: one real client, human-double-checked alongside the automation** for the first several publishes, before trusting it broadly.
- **Size: M.**

### Phase 5 — External productization (only after Phases 1–4 have run against real clients)
- **Now** the deferred pieces from PRD §4 get built: Google OAuth verification (domain + privacy policy + submission, ~3–10 business days if clean), Open Connector for multi-tenant token custody, incremental OAuth (read at signup, write at retainer upgrade), BullMQ replacing cron, Infisical replacing `.env`, GlitchTip/Prometheus replacing log+Slack, the SaaS boilerplate's public auth/Stripe billing, and Host A's fuller infrastructure.
- Add the staging environment.
- Multi-tenant onboarding, tested against Phase 4's blast-radius design before the first external signup.
- **Size: L**, and explicitly the phase most likely to reveal problems Phases 1–4 couldn't surface. Its start date is "when Phases 1–4 have proven themselves," not a fixed date picked today.

## 5. What "done" means

Not "the code exists" — "it ran unattended against a real client for real weeks and nothing silently broke." Phase 1 isn't done when the last Tier A module is written; it's done when a report shipped correctly, unattended, for three consecutive weeks. Same bar every phase after — the standard this whole plan holds every OSS tool claim to, applied to our own code and our own scoping decisions alike.
