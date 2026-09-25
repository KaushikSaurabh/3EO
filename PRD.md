# SEO / AEO / GEO Ops Automation — Product Plan

Status: Draft v3 · 2026-09-02 · Owner: Johnny

Source of truth for the automation-app extension of this repo's ops tracker (`Worksheet _ AEO_GEO_SEO _ WE-Viral.xlsx`). Rendered version: `docs/product-plan.html`. Technical/deployment/schedule companion: `BUILD_PLAN.md` (rendered: `docs/build-plan.html`).

**v3 change note**: an adversarial review round (one general-purpose pre-build audit, one `ecc:architect` independent pass, plus two closing research threads) caught a plan-breaking bug before any code was written — Testing-mode OAuth refresh tokens expire every 7 days, directly contradicting the pilot's own "run unattended for weeks" success bar — and a real gap in the data model (nowhere to store task results). Both fixed below, along with a dozen smaller cheap-now/expensive-later items. See §7 and §13.

## 1. Origin & what changed

Started as: "an app where a user signs up, enters a client name, selects tasks or the full suite, we bill them, the app executes everything and hands back reports." After a plausibility pass, that pitch doesn't survive contact with reality unchanged — about a third of the 29-task tracker depends on data or relationships no software can automate, and one of the most valuable pieces (SERP rank tracking) sits inside live, unresolved litigation (Google v. SerpApi, DMCA §1201 anti-circumvention claims, filed Dec 2025).

What survived: a real, sellable pipeline that automates as much as free/OSS tooling honestly allows, is explicit about where a human has to sit, reuses mature open-source instead of building infrastructure from scratch, builds only what the current phase needs (v2), and — as of v3 — has been through an adversarial pre-build review specifically to catch expensive mistakes before engineering time is spent, not after.

## 2. The pipeline

```
Analyze (fully automatic)  →  Draft (fully automatic)  →  Approve (human, one click)  →  Publish
     GSC / GA4 / PSI /          LLM writes the                 client approves         ┌─ self-serve: client
     crawler / DataForSEO /     content or                     the draft               │  publishes it themselves
     Elmo                       recommendation                                          └─ retainer: agency human
                                                                                            (Extension 1 only — publish
                                                                                            write-access doesn't
                                                                                            exist until then)
```

Approve is the only mandatory human step. Through Phase 5, Publish is always self-serve — our own team (or the client themselves) reviews the output and acts on it directly. The retainer branch (agency-executed publish via elevated OAuth) doesn't exist until Extension 1, deliberately deferred post-Phase-5 (see BUILD_PLAN.md §4b, 2026-09-25) rather than built as Phase 4.

## 3. Task tiering (from the 29-task tracker)

| Tier | Count | Automatable? | Examples |
|---|---|---|---|
| **A — Autopilot** | 10 | Fully, on free official APIs, zero legal risk | GSC health, GA4 analysis, CWV/PSI, sitemap, schema validation, AI-crawler audit, monthly report compile |
| **B — Assisted** | 7 | AI drafts, human (client) approves before anything ships | Alt text, internal-linking suggestions, on-page rewrites, AEO restructuring, blog drafts, GBP post copy, entity updates |
| **C — Data/relationship-dependent** | 12 | Needs paid data (DataForSEO) or is genuinely human labor | Keyword/backlink gap, toxic-backlink ID, rank tracking, AI-citation tracking, PR outreach, guest-post pitching |

Tier C PR/guest-posting tasks are scoped down to *suggest + draft content*, not execute — outreach stays human, and this piece is explicitly cuttable if it slows launch.

Tasks (`TSK-*`) and deliverables (`DEL-*`) are modeled differently, per §13's finding: **tasks fetch from APIs and write facts; deliverables (like the monthly report compile) read already-stored facts and compose them.** A deliverable that re-fetches from source APIs is slow, burns quota, and can disagree with the dashboard reading the same period.

## 4. Tooling — pilot phase vs. external phase

Two different stacks, on purpose. Pilot tooling costs nothing (with one named exception, see below) and adds nothing today's actual scale doesn't need; external tooling is deferred until there's a proven product and a real reason to carry the extra weight.

### Pilot phase (Phases 1–3)

| Capability | Tool | Cost | Notes |
|---|---|---|---|
| Auth for GSC/GA4 | **Google service account**, added as a Viewer on each client's property | $0 | **Not OAuth.** Testing-mode OAuth's refresh token expires every 7 days — directly incompatible with "run unattended for weeks." A service account has no token expiry and no consent screen. Tier A needs zero OAuth as a result |
| Auth for PSI/CrUX | API key | $0 | no auth needed at all |
| GSC + GA4 client libraries | `googleapis`/`@googleapis/searchconsole` + `@google-analytics/data` (Google's own Node team, Apache-2.0) | free | closed decision — not `seo-monster` (Python/MCP-only, wrong runtime for a backend service) or `crawlseo` (private Next.js app, no `exports`, missing GA4 entirely) |
| Sitemap monitoring | `robots-parser` + a small XML parser (e.g. `fast-xml-parser`) | free/MIT | thin, purpose-built |
| Site crawl / technical audit | **Crawlee** (Apache-2.0, Apify, 22k+★, actively released) as the crawl engine, with SEO-specific checks (titles/canonicals/headings) written on top, using `puneetindersingh/open-seo-crawler`'s MIT source as a reference, not a dependency | free | Crawlee is a mature, Node-native crawling engine; neither evaluated MCP-shaped bundler fit the "cron job calls a function" use case |
| Scheduling | **Cron-triggered, resumable driver** — not a job queue | $0 | Cron doesn't give retry/backoff for free the way BullMQ would, so `job_run_steps` (see below) is the pilot's actual retry mechanism, not a nice-to-have built ahead of need. Requires an advisory lock against overlapping runs and a deterministic idempotency key — see `BUILD_PLAN.md` §2 |
| Secrets | Git-ignored `.env` + shared password manager | $0 | Correct upgrade trigger: **the first per-tenant credential that has to live in Postgres**, not team size or environment count |
| Error tracking | Log file + Slack webhook on failure, **plus a free heartbeat ping** (healthchecks.io or cronitor) on successful completion | $0 | The webhook only fires on a thrown error; the heartbeat is what catches "cron didn't run at all" (box rebooted, container down) — silence is the actual most likely pilot failure mode |
| Backup | Nightly `pg_dump` → **Cloudflare R2** (not Backblaze B2) | $0 | R2's free tier has zero egress fees unconditionally; B2 caps free egress at 3x stored data, which a restore-*testing* workflow (repeatedly pulling the same files down) can plausibly exceed |
| Hosting | **~$15/mo Hetzner box**, named exception to $0 — see §6 | ~$15/mo | Oracle Always Free downgraded from primary to optional/speculative |
| CI/CD | GitHub Actions, build + push to GHCR, box does `docker compose pull && up -d` | $0 | Building a Next.js image on a 2-OCPU ARM box directly is slower and more failure-prone than a free CI build — "no CI/CD" was costing more ops, not less |
| Content drafting | LLM (Claude) — must pass `ai_tell_lint` before reaching Approve, capped retry then a `lint_failed` status surfaced to a human | usage-based, small at pilot volume | Tier B, Phase 2 |
| Keyword / backlink / rank data | DataForSEO, pay-as-you-go, Standard queue enforced in code | ~$0.15–0.20/client/month | Tier C, Phase 3 |
| AI-citation / AEO tracking | `elmohq/elmo`, self-hosted, **own database** (not just own schema) on the same Postgres cluster; real answer-engine capture needs a scraper-provider subscription (Cloro/BrightData/Oxylabs/Olostep/DataForSEO), the "own per-provider API keys" line only covers the cheaper direct-model-API approximation route — see §10 correction 2026-09-07 | MIT, 303★ — shared subscription floor (~$49/mo Oxylabs, cheapest), not a flat per-client fee, see §10 | Tier C, Phase 3 — see §13 for why a shared schema and shared keys would both be mistakes here |

**The one deliberate exception to $0**: hosting. See §6 for why Oracle Always Free doesn't actually serve the pilot's purpose and Hetzner is the honest default, not a fallback.

### External phase (Phase 5+) — deferred, not designed away

| Capability | Tool | License | Deferred because |
|---|---|---|---|
| Public OAuth for external clients | Google verification (sensitive scopes, ~3–10 business days if clean) | — | No public consent screen exists until Phase 5 |
| Per-tenant OAuth + token vault | `oomol-lab/open-connector`, self-hosted | Apache-2.0 — not Nango, whose license bars our exact use case | Solves a multi-tenant token problem the pilot's service-account model doesn't have |
| Background job scheduler at real scale | BullMQ (Redis) + Flow Producer DAGs, executing the same step-array task-module contract already built in the pilot | MIT — not Temporal (too heavy), Windmill (AGPL re-expose risk), or Inngest (SSPL) | Solves durability/concurrency cron's single-process model doesn't have |
| Observability | GlitchTip + Prometheus/Grafana | MIT/Apache-2.0 | Solves multi-service debugging a log file doesn't have |
| Postgres backup at scale | WAL-G + restore-test | Apache-2.0 — not pgBackRest (archived) | `pg_dump` is enough until data volume/criticality grows |
| Secrets platform | Infisical | MIT core / `ee/` paid | Solves multi-person secret sprawl `.env` doesn't have |
| Public auth / billing | Hand-rolled (NextAuth + Stripe directly), **not** a pre-built SaaS boilerplate | — | See §13 — grafting a boilerplate's own Prisma schema onto an already-designed data model is an undisclosed rewrite; deciding to hand-roll this in Phase 5, once there's an actual signup flow to build, removes the conflict entirely rather than papering over it |

## 5. Architecture

**Pilot (Phases 1–3)**: a Hetzner box (~$15/mo, see §6), Postgres, a **resumable** cron-triggered driver (not a fire-and-forget script), Google service-account + API-key auth, `.env` secrets, log+Slack+heartbeat alerting, `pg_dump`-to-R2 backups, GitHub Actions CI. No queue, no token broker, no observability platform, no billing, no OAuth at all for Tier A.

**External (Phase 5+)**: modular monolith, one shared Postgres with `tenant_id` + row-level security **enabled from day one** (cheap on a small schema; retrofitting RLS means auditing every query written without it — this is decided now, not deferred). Elmo and Open Connector on separate databases in the same cluster. Job queue replaces cron once durability/concurrency needs outgrow it. Kubernetes only past even that.

**The upgrade path is deliberate, but four specific claims from v2 needed fixing to actually be true** (found in review, §13):
- Task modules are an **ordered array of named steps**, each independently retryable, not a single `fetch → normalize → write` function — this is what lets BullMQ's Flow Producer DAGs schedule them later without a rewrite, and it's also exactly what the pilot's resumable cron driver needs anyway.
- Task modules take an explicit **`ctx` object** (`{ tenantId, credentials, db, logger, usage }`) — no `process.env` or module-level DB singleton reads inside `/packages/tasks`. Ambient state works today with one grant and one database; it breaks silently under per-tenant credentials.
- **The web app never invokes a task module directly — it only reads tables.** Same-process temptation today, hard requirement once Phase 5 splits web and worker.
- Scheduling lives in a `tenant_task_schedules` table, read by a dumb cron tick, not encoded in a crontab file — a crontab can't express per-tenant cadences or timezones, which Phase 5 needs.

## 6. Hosting: Oracle Always Free demoted, Hetzner is the default

v2 treated Oracle Always Free as the pilot's foundation. Two independent findings changed that:

- **"Out of capacity" is a structural, worsening problem, not a rare glitch** — documented cases of automated retry scripts running 24/7 for 30+ days (100,000+ API calls) before landing an ARM instance; some forum reports of 3 months with zero success in busy regions. Real account-suspension-without-warning reports are also a recurring, documented pattern specific to Oracle.
- **More importantly, it undermines the pilot's actual purpose.** Phase 1's whole deliverable is a reliability proof — "ran unattended for three weeks, nothing silently broke." Running that proof on a host that can vanish for reasons outside the code makes every failure ambiguous: is it our bug, or did the free host disappear? That ambiguity defeats the one thing the pilot exists to establish.

**Decision: spend the ~$15/mo on a Hetzner box from Phase 0.** This is a named, deliberate exception to the $0 target, not a silent one — $45 across the whole pilot buys an unambiguous reliability signal, which is the phase's only real deliverable. Oracle Always Free can still be pursued opportunistically as a free background attempt (a decoupled retry script, never a dependency anything is scheduled against) — if it lands, great, it becomes a second environment or a cost-free replacement later; if it doesn't, nothing was blocked on it.

## 7. Why v1 over-built this (kept, not deleted, per the memory system's own rule)

v1 added OpenReplay (a whole dedicated VPS, 7-service stack, ongoing patch burden) after a fair question about Microsoft Clarity — but no tracker task actually required session-replay data. The miss: when the dependency became a problem, the response was "find a better tool," not "check whether this needs to exist at all." The same root cause almost recurred across Open Connector, BullMQ, GlitchTip/Prometheus, Infisical, and the SaaS boilerplate — all being built for a multi-tenant, publicly-signed-up product that doesn't exist yet. §4's pilot/external split is the fix, applied once to the whole stack.

## 8. Risk register

### Blocking
| Risk | Failure scenario | Status |
|---|---|---|
| No token-custody design (Phase 5+) | A breach hands an attacker live publish-access to every client's Google Business Profile | Open Connector + Infisical, when Phase 5 builds them. We've audited Open Connector's *license*, not its security architecture — verify the latter before storing a real token |
| Multi-tenant blast radius once writes exist (Extension 1+) | A bug attaches client A's draft to client B's account | **Resolved in design** — bound token + tenant-named confirm + server-side three-way assertion, see §9. Not relevant until Extension 1 (post-Phase-5, see BUILD_PLAN.md §4b) |

### High
| Risk | Status |
|---|---|
| **Testing-mode OAuth refresh tokens expire every 7 days** | **Resolved by removal** — Tier A now uses a Google service account (no token, no expiry) instead of user OAuth. This would have silently killed the pilot on day 8, every time, and looked like a code bug. Caught in adversarial review before any code was written |
| No overlap guard / unenforced idempotency on the cron runner | **Resolved in design** — `pg_try_advisory_lock` keyed on cadence prevents overlapping runs; `job_run_steps.idempotency_key` is a DB `UNIQUE` constraint (not just a column), derived deterministically from `(tenant_id, task_id, logical_period, step_name)` |
| No dead-man's-switch — silence (box down, cron not firing) is indistinguishable from success | **Resolved in design** — free heartbeat ping (healthchecks.io/cronitor) on successful completion, alerting on absence, not just on thrown errors |
| No results storage — nothing records actual task output beyond an unspecified pointer | **Resolved in design** — `metrics` (long-format numeric facts) and `findings` (first-seen/last-seen/resolved) tables, see `BUILD_PLAN.md` §2. This was flagged as genuine rework if skipped, not a later caller-swap |
| GSC/GA4 data isn't final for 48–72 hours; naive daily fetch permanently corrupts trend history once revised numbers arrive | **Resolved in design** — `metrics` keyed on `(tenant_id, metric_key, dimensions, period_date)` with upsert-on-refetch, distinct from `observed_at`; each run re-fetches a trailing window, not just yesterday |
| Rate limits (GSC, PSI ~1req/s, GA4) unmodeled against a sequential per-client loop | **Resolved in design** — a shared limiter + backoff lives in `/packages/integrations`, not reimplemented per task module |
| Oracle Always Free reliability | **Downgraded to optional/speculative, no longer the pilot's dependency** — see §6. Hetzner (~$15/mo) is the named, deliberate default |
| Backblaze B2's free-egress cap (3x stored data) could bite a restore-testing workflow | **Resolved by switching to Cloudflare R2** — zero egress fees unconditionally, same $0, same integration effort |
| DataForSEO "Live" vs "Standard" queue cost trap | Mitigated at the code level — Standard queue is the default in `integrations/dataforseo.ts`. Real dollar impact at near-term scale is small (§10) |
| Every dependency (GSC/GA4/GBP/PSI/DataForSEO/Elmo APIs) can change or sunset on someone else's timeline | Accepted, ongoing — Google is sunsetting the Custom Search API by Jan 1, 2027 |
| OSS foundation is young (Elmo 303★ as of 2026-09-07, was 146★ at last check; Open Connector ~800★) | Accepted, sized |
| Google v. SerpApi litigation | De-risked, not resolved — hearing Sept 29, 2026 |

### Medium
| Risk | Status |
|---|---|
| DataForSEO isn't Ahrefs/Semrush-grade | Open — run a 2–4 week shadow comparison before client-facing numbers |
| AI-citation "reference rate" is inherently noisy | Open — needs confidence-interval framing |
| AI-drafted content shipping without the house quality bar | Resolved in design — `ai_tell_lint` gate, now with a defined failure path: capped regeneration attempts, then `lint_failed` surfaced to a human with attempt count and lint output persisted |
| `usage_ledger.cost_usd` precision — a naive `numeric(10,2)` would round fractional-cent DataForSEO costs to zero | New, resolved in design — use sufficient decimal precision, see `BUILD_PLAN.md` §2 |
| Elmo's cost in `usage_ledger` would record our *estimate* of its cost, not its actual cost, unless verified | **Partially resolved 2026-09-07** — real per-provider pricing pulled from Elmo's own docs, see §10; the original estimate itself needed revision (it undercounted the scraper-subscription route entirely). Still open: whether Elmo's own dashboard/API surfaces per-call cost for `usage_ledger`, unverified against a running instance — check in Phase 0 |

## 9. Publish safety design (relevant from Extension 1 onward — see BUILD_PLAN.md §4b)

**Moved out of the sequential phase plan, 2026-09-25** — deliberately deferred to after Phase 5 ("the app") is built and proven, not before it. The mechanism design below is unchanged; what changed is the *target*.

**Target, reconsidered:** the original assumption was publishing directly into each client's own existing CMS (concretely, a GitHub Contents-API PR against `edunews.today`'s Keystatic `main`) — scoped once, then pulled back the same session ("I just want writing drafts, not wire their publishing," 2026-09-18), a sign the per-client-integration shape was too wide. New direction: a parallel, barebone CMS that 3EO itself owns and hosts, with a client pointing DNS at it (e.g. a CNAME/subdomain) instead of 3EO integrating with N different client CMSs. Logistics (DNS mechanism, rendering/serving, per-client customization) are **explicitly undecided** — worked out when Extension 1 is actually built.

Three layers, deliberately small — this part doesn't change with the target:

1. **Bound publish token.** At Approve, generate a signed token scoped to `(tenant_id, content_id, target_platform, target_account_id)`, short TTL, single-use, **stored hashed, not raw** — a DB read or backup leak shouldn't hand out a live publish credential.
2. **Human-visible preview naming the tenant.** Confirms via *"Publish to [Client Name]'s Google Business Profile,"* not a generic confirm.
3. **Server-side three-way tenant assertion**, immediately before the write call. Any mismatch aborts loud.

Plus: single-use tokens, a per-tenant daily publish cap, an immutable audit log (enforced at the DB level — no `UPDATE`/`DELETE` grant on that table, not just a naming convention), and the first real rollout runs against one low-risk, consenting client, human-double-checked.

## 10. Unit economics (first-pass model, pending production metering)

**Pilot phase (1–3): ~$15/month** (Hetzner, per §6 — the one deliberate paid exception; everything else is $0).

**Once Tier C exists (Phase 3+), variable cost per client per month:**
| Source | Basis | Est. cost |
|---|---|---|
| DataForSEO | ~200–300 SERP calls/month, Standard queue | ~$0.15–0.20 |
| LLM content drafting | ~15 drafts/month, Sonnet 5 | ~$0.55–0.60 |
| AI-citation tracking (Elmo) | see correction below — priced per tracked prompt, not per client | shared ~$49/mo floor (Oxylabs) + ~$0.15/prompt marginal — **not** a flat $5–8/client fee |
| **Total variable (SERP + LLM only; Elmo priced separately, see below)** | | **~$0.70–0.80/client/month, plus Elmo's shared floor** |

**Elmo cost correction, verified 2026-09-07** (source: elmohq.com/docs/user-guide/providers + github.com/elmohq/elmo, MIT, 303★ — see `research/dataforseo-alternatives-2026-09-07/` for the sibling DataForSEO review this same session): the original $5–8/client/month figure above was an unvalidated guess that undercounted two real things. First, Elmo prices per **tracked prompt**, assuming ~300 evaluations/month/prompt (~5 runs/day × 2 surfaces): the cheapest real-answer-engine scraper is Oxylabs at ~$0.15/prompt/month, but it's gated behind a **$49/mo minimum plan** (covers ~325 prompt-months) — a subscription shared across the whole client roster, not a per-client line item, so it amortizes down as client count grows (same shape as the DataForSEO-alternatives review's SE Ranking finding, see §12 item #2). Second, this doc's "own per-provider API keys" architecture line (§4) describes the cheaper **direct-model-API** route (Anthropic ~$4–5, OpenAI ~$2–3 per tracked model at 150 calls/month) — cheaper per call, but it approximates the underlying LLM rather than the real ChatGPT-app/Google-AI-Mode consumer surfaces Elmo's own docs call the "recommended" data source. Real per-client cost = (that client's share of the shared scraper floor) + any direct-model-API cross-checks used — not a flat number; revisit once real client/prompt counts exist.

**Once external infrastructure exists (Phase 5+)**: ~$30–40/month fixed, amortizing down with client count. **Elmo's AI-citation tracking is still the real cost driver** once its shared floor is added — the figure to validate first with a running instance.

## 11. Decisions log

- MVP scope = Tier A only, first, on the pilot stack from §4.
- **Tier A needs zero OAuth** — Google service accounts (GSC/GA4) + an API key (PSI) replace the Testing-mode OAuth grant that would have expired every 7 days. Auth (real, per-tenant OAuth) stays deferred to Phase 5, now for GBP write-access specifically, not for Tier A at all.
- **Hosting = Hetzner (~$15/mo) from Phase 0**, a named exception to $0 — Oracle Always Free undermines the pilot's own reliability-proof purpose and is demoted to an opportunistic, non-blocking background attempt.
- Backup target = Cloudflare R2, not Backblaze B2 (egress-fee structure is safer for restore-testing).
- CI/CD from Phase 0 — GitHub Actions build+push, not building images on the pilot box directly.
- Tier A bundler decision **closed**: build directly on `googleapis`/`@google-analytics/data` + Crawlee, not `seo-monster` (wrong runtime) or `crawlseo` (not embeddable, missing GA4).
- **Drop the pre-built SaaS boilerplate**; hand-roll auth/Stripe in Phase 5 when there's an actual signup flow — avoids an undisclosed data-layer rewrite from grafting the boilerplate's own Prisma schema onto ours.
- Task modules are step arrays with an explicit `ctx` object, not single ambient-state functions — makes the pilot→external migration claim actually true, not just stated.
- Multi-tenant RLS enabled from day one, not deferred to Phase 5 — cheap now, expensive to retrofit.
- Tasks write facts (`metrics`/`findings`); deliverables read facts and compose — not modeled identically.
- Elmo gets its own database (not just schema) and its own per-provider API keys for accurate cost measurement.
- Cost model for Tier C = agency absorbs the metered cost — no BYOK, client experience is click-and-go.
- Rank tracking ships via DataForSEO whenever Tier C is built; litigation-adjacent risk explicitly accepted.
- PR outreach / guest posting scoped to suggest-and-draft only.
- Borrow OSS wherever license permits — full stack audited; Infisical's `ee/` and Nango avoided.
- **Superseded 2026-09-25 — Tier B/C tasks are now scheduled/automated by default, one deliberate exception.** The original 2026-09-12 decision (manual-trigger only, no `tenant_task_schedules` row) held until Johnny's explicit reversal: all Tier B/C tasks should be "automated by design," the earlier manual-only stance was more caution than the pilot actually needs. 11 of 13 Tier B/C tasks now carry real `tenant_task_schedules` rows (Tier B monthly, Tier C weekly, matching the cadence already set for the 4 tasks scheduled earlier the same day). **Two deliberate holds, not oversights:**
  - `blog-post-draft` stays manual-trigger only, permanently, by Johnny's explicit call — he wants to trigger and read real drafted articles himself before this ever runs unattended, a quality-control gate on client-facing content, not a technical limitation.
  - `ai-citation-tracking` stays unscheduled for now, but for an infra reason, not a policy one — it needs `CDP_CAPTURE_URL` (a persistent, logged-in Chrome instance), which doesn't exist anywhere yet; that's the still-on-hold Hetzner/persistent-Chrome work. Scheduling it today would just produce a guaranteed weekly `failed` row with zero corrective action available. Schedule it once that infra lands, not before.
  A per-tenant run quota tied to subscription plan is still the eventual real gate against runaway Tier C spend once there's a billing system to hang it off of (`tenants.plan_tier` is still deliberately absent, §2 in `BUILD_PLAN.md`) — not provisioned yet, and the current single-tenant pilot scale doesn't yet need it.

## 12. Open items

1. GBP API scope tier (sensitive vs. restricted) — resolve in Google Cloud Console when Phase 5 needs it. **Explicitly deprioritized by Johnny 2026-09-13 - revisit near the end, not now.** Confirmed directly against Google's own docs (developers.google.com/my-business/content/basic-setup, implement-oauth) while the question was live: Business Profile APIs require OAuth 2.0 - there is no service-account path, and none of our existing GSC/GA4 service-account setup extends to it. The structural reason: GSC lets you add a service account's email as a delegated property user the same as a human's; a Business Profile listing has no equivalent - access is modeled entirely around the actual owning/managing Google Account authorizing via OAuth. A real per-tenant OAuth flow (already scoped as Phase 5 work above) is the only path, not an extension of what exists today. Secondary, unverified-on-primary-docs finding worth checking when this is picked back up: recent reports suggest new GCP projects now start at zero quota for these APIs and require a formal access request (a GBP verified 60+ days, a real business site, a stated use case) before Google grants real quota - confirm directly before assuming OAuth alone is sufficient.
2. Run a 2–4 week DataForSEO shadow comparison before client-facing numbers ship (Phase 3). **Vendor choice and cost, settled 2026-09-07** — see `research/dataforseo-alternatives-2026-09-07/REVIEW.md`: every real alternative (Ahrefs, Majestic, SE Ranking, Semrush, SerpApi) either costs 40x-2000x more per unit at pilot-scale volume or carries a fixed monthly floor ($129-$1,499+) that only makes sense far past pilot client counts; DataForSEO stays Phase 3's default. The shadow *quality* comparison itself is still open, unstarted work.
3. Revisit the Google v. SerpApi risk acceptance after the Sept 29, 2026 hearing.
4. Verify Open Connector's token-isolation architecture before Phase 5 stores a real token.
5. Validate the unit-economics model against real metering once Tier C exists — especially Elmo's actual per-call cost. **Partially settled 2026-09-07**: real published per-provider figures now in §10 (shared $49/mo Oxylabs floor + per-prompt marginal, not flat per-client); still need real client/prompt counts and a running instance to confirm actual spend.
6. Build and canary-test the publish safety design before Phase 4 enables it broadly.
7. Verify in Phase 0 whether Elmo returns per-call provider cost data; if not, provision it with dedicated per-provider keys.
8. Decide a client-offboarding / data-deletion / retention policy before real client data accumulates — easier now than after `publish_audit_log`'s immutability collides with a deletion request later.
9. Attempt Oracle Always Free opportunistically (decoupled retry script) — non-blocking, per §6.

## 13. What the adversarial review changed (full detail in `BUILD_PLAN.md` §2, §4)

Two independent reviews (a general-purpose pre-build audit, and `ecc:architect`) plus two closing research threads (Tier A bundler; Oracle/backup reliability) ran against this plan before Phase 0 started. Headline findings are folded into §4–§11 above; the full data-model rework (new `tenant_properties`, `runs`, `tenant_task_schedules`, `metrics`, `findings` tables, and the reasoning for each) lives in `BUILD_PLAN.md` §2 since it's implementation detail. The single most important outcome: **a plan-breaking bug (7-day OAuth expiry) was caught before any code existed**, for the cost of an adversarial review pass rather than a broken pilot discovered on day 8. This is the reason "solid plan first" was worth the time it took.

## 14. Sequencing

Build and run this against **our own existing clients first**, on the pilot stack from §4 — no public signup, no stranger's Google account, no billing flow. Blast radius stays contained to accounts we already operate. Prove reliability and the content-quality gate, get real per-client cost numbers from Phase 3's usage ledger, *then* externalize — and only then does Phase 5's heavier stack get built.
