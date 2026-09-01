# SEO / AEO / GEO Ops Automation — Product Plan

Status: Draft v2 · 2026-09-02 · Owner: Johnny

Source of truth for the automation-app extension of this repo's ops tracker (`Worksheet _ AEO_GEO_SEO _ WE-Viral.xlsx`). Rendered version: `docs/product-plan.html`. Technical/deployment/schedule companion: `BUILD_PLAN.md` (rendered: `docs/build-plan.html`).

**v2 change note**: cut OpenReplay/Klaro entirely (added after a Clarity question, never actually required by any tracker task — see §7), deferred all auth/OAuth-verification/multi-tenant infrastructure to Phase 5, and re-scoped the pilot phase to a genuinely $0/month stack. See §7 for the full reasoning on why v1 over-built this.

## 1. Origin & what changed

Started as: "an app where a user signs up, enters a client name, selects tasks or the full suite, we bill them, the app executes everything and hands back reports." After a plausibility pass, that pitch doesn't survive contact with reality unchanged — about a third of the 29-task tracker depends on data or relationships no software can automate (proprietary backlink/keyword indexes, PR outreach, guest-post pitching), and one of the most valuable pieces (SERP rank tracking) sits inside live, unresolved litigation (Google v. SerpApi, DMCA §1201 anti-circumvention claims, filed Dec 2025).

What survived: a real, sellable pipeline that automates as much as free/OSS tooling honestly allows, is explicit about where a human has to sit, reuses mature open-source instead of building infrastructure from scratch — and, as of v2, builds only what the *current* phase needs rather than what a mature multi-tenant SaaS will eventually need.

## 2. The pipeline

```
Analyze (fully automatic)  →  Draft (fully automatic)  →  Approve (human, one click)  →  Publish
     GSC / GA4 / PSI /          LLM writes the                 client approves         ┌─ self-serve: client
     crawler / DataForSEO /     content or                     the draft               │  publishes it themselves
     Elmo                       recommendation                                          └─ retainer: agency human
                                                                                            (Phase 4+ only — publish
                                                                                            write-access doesn't
                                                                                            exist during the pilot)
```

Approve is the only mandatory human step. During the pilot (Phases 1–3), Publish is always self-serve — our own team reviews the output and acts on it directly, since we're the ones running the pilot on our own clients. The retainer branch (agency-executed publish via elevated OAuth) doesn't exist until Phase 4.

## 3. Task tiering (from the 29-task tracker)

| Tier | Count | Automatable? | Examples |
|---|---|---|---|
| **A — Autopilot** | 10 | Fully, on free official APIs, zero legal risk | GSC health, GA4 analysis, CWV/PSI, sitemap, schema validation, AI-crawler audit, monthly report compile |
| **B — Assisted** | 7 | AI drafts, human (client) approves before anything ships | Alt text, internal-linking suggestions, on-page rewrites, AEO restructuring, blog drafts, GBP post copy, entity updates |
| **C — Data/relationship-dependent** | 12 | Needs paid data (DataForSEO) or is genuinely human labor | Keyword/backlink gap, toxic-backlink ID, rank tracking, AI-citation tracking, PR outreach, guest-post pitching |

Tier C PR/guest-posting tasks are scoped down to *suggest + draft content*, not execute — outreach stays human, and this piece is explicitly cuttable if it slows launch.

## 4. Tooling — pilot phase vs. external phase

Two different stacks, on purpose. Pilot tooling is chosen to cost nothing and add nothing that today's actual scale (a handful of pilot clients) doesn't need; external tooling is deferred until there's a proven product and a real reason (public signups, real concurrency, a team beyond 1–2 people) to carry the extra weight.

### Pilot phase (Phases 1–3) — what actually gets built now

| Capability | Tool | Cost | Why this, not the heavier option |
|---|---|---|---|
| Auth | **Existing Google Workspace OAuth** (Testing mode, `himanshu@we-viral.com`, already working) | $0 | Testing mode allows 100 test users — far more than a handful of pilot clients. No public consent screen, no verification submission needed yet |
| GSC + GA4 + PSI/CrUX + sitemap | official Google APIs, or `avansaber/seo-monster` / `crawlseo/crawlseo` as a bundled foundation | free / MIT | pick one bundler — open item |
| Site crawl / technical audit | `puneetindersingh/open-seo-crawler` | free / MIT | confirmed |
| Scheduling | **Cron-triggered script**, not a job queue | $0 | 1–3 clients doesn't create a concurrency problem a queue solves. Upgrade trigger: real job overlap, or client count high enough that sequential execution is too slow (see §8) |
| Secrets | **Git-ignored `.env`** + shared password manager | $0 | A 1–2 person team doesn't need centralized secret rotation/audit yet. Upgrade trigger: team grows, or a second environment needs its own secret set |
| Error tracking | **Log file + a Slack webhook on failure** | $0 | A full observability stack solves a multi-service, multi-client-concurrency problem this phase doesn't have |
| Backup | Nightly `pg_dump` → Backblaze B2 (free 10GB tier) | $0 | PITR-grade backup (WAL-G) earns its way back in with real data volume/criticality; a pilot's data is small and reconstructible |
| Hosting | **Oracle Cloud Always Free** (2 OCPU/12GB ARM, cut from 4/24 in June 2026 — still free forever, not a trial) | $0 | Comfortably covers Postgres + a small script at this scale. Real caveat: Oracle has changed this once already without notice, and regional capacity isn't guaranteed — fallback is a ~$15/mo Hetzner box if provisioning fails |
| Content drafting | LLM (Claude) — **must pass `ai_tell_lint` before reaching Approve** | usage-based, small at pilot volume | Tier B, Phase 2 |
| Keyword / backlink / rank data | DataForSEO, pay-as-you-go, Standard queue enforced by default in code | usage-based, ~$0.15–0.20/client/month at pilot volume | Tier C, Phase 3 |
| AI-citation / AEO tracking | `elmohq/elmo`, self-hosted, own Postgres schema | MIT, usage-based LLM pass-through (~$5–8/client/month) | Tier C, Phase 3 |

**Pilot-phase fixed infrastructure cost: $0/month.** The only real spend is Tier C's metered API calls (DataForSEO + Elmo), which don't start until Phase 3 and are small at pilot client counts (see §10).

### External phase (Phase 5+) — deferred, not designed away

These are still the right calls *once there's a proven product and a public signup flow* — they solve real problems that don't exist yet:

| Capability | Tool | License | Deferred because |
|---|---|---|---|
| Public OAuth for external clients | Google verification (sensitive scopes, ~3–10 business days if clean) | — | No public consent screen exists until Phase 5 — nothing to verify yet |
| OAuth token vault, multi-tenant | `oomol-lab/open-connector`, self-hosted | Apache-2.0 (confirmed from repo `LICENSE.txt`; **not Nango** — its Elastic License 2.0 explicitly bars our exact "hosted service to third parties" use case) | Solves a multi-tenant token problem the pilot's single Google Workspace grant doesn't have |
| Background job scheduler at real scale | BullMQ (Redis) + `job_run_steps` idempotency table + Flow Producer DAGs | MIT (not Temporal — 30+ table schema, more ops maturity than needed; not Windmill — AGPL "re-expose to users" clause is a live legal question for a client-facing product; not Inngest — SSPL, avoidable ambiguity) | Solves a concurrency/retry problem cron doesn't have at 1–3 clients |
| Observability | GlitchTip (Sentry-wire-compatible) + Prometheus/Grafana | MIT / Apache-2.0 | Solves a multi-service, multi-client debugging problem a log file doesn't have |
| Postgres backup at scale | WAL-G + object storage + scheduled restore-test | Apache-2.0 (not pgBackRest — archived April 2026, unmaintained) | Solves an RPO/RTO problem `pg_dump` is good enough for until data volume/criticality grows |
| Secrets management | Infisical, self-hosted | MIT core / proprietary `ee/` needs a paid seat license | Solves a multi-person, multi-environment secret-sprawl problem `.env` doesn't have yet |
| Billing / auth / multi-tenant shell | `mickasmt/next-saas-stripe-starter` | MIT | Nothing to bill or authenticate until there's a public signup flow |

## 5. Architecture

**Pilot (Phases 1–3)**: one free-tier box (Oracle Always Free, 2 OCPU/12GB), Postgres, a cron-triggered script per cadence, existing OAuth credentials, `.env` secrets, log-file + Slack alerting, `pg_dump` backups. That's the whole stack. No queue, no token broker, no observability platform, no billing.

**External (Phase 5+)**: modular monolith, not microservices — 2026 guidance is consistent on this even at that stage. One shared Postgres, multi-tenant via `tenant_id` + row-level security. Elmo and Open Connector point at the same instance, separate schemas. Background job queue becomes mandatory once cron can't keep up. Kubernetes is a later-stage move past even that — premature until a specific bounded context proves it needs independent scaling. Incremental OAuth: base signup grants read-only scopes only, retainer upgrade triggers a second consent screen for write scopes, every grant logged.

**The upgrade path between the two is deliberate, not a rewrite**: `/packages/tasks` (one module per tracker task, per `BUILD_PLAN.md` §1) doesn't change shape when cron becomes BullMQ or `.env` becomes Infisical — only what invokes those modules changes.

## 6. Risk register

### Blocking
| Risk | Failure scenario | Mitigation / status |
|---|---|---|
| No token-custody design (Phase 5+) | A breach hands an attacker live publish-access to every client's Google Business Profile, not just our data | Open Connector (self-hosted) + Infisical for general secrets, **when Phase 5 builds them**. Caveat carried forward: we've audited Open Connector's *license*, not its security architecture — verify the latter before storing a single real token in it |
| Multi-tenant blast radius once writes exist (Phase 4+) | A queue bug attaches client A's approved draft to client B's OAuth token → wrong content posted to a real client's live profile | **Resolved in design** — bound single-use publish token + human-visible tenant-named confirm + server-side three-way tenant assertion before any write call, see §9. Not relevant until Phase 4, since pilot-phase Publish is always self-serve/manual |

### High
| Risk | Status |
|---|---|
| Oracle Always Free reliability | **accepted, monitored** — Oracle silently halved the ARM allocation in June 2026 with no announcement; regional capacity for the free ARM shape isn't guaranteed at signup. Fallback: ~$15/mo Hetzner box if provisioning fails or terms change again — this is the honest "free until it's the bottleneck" trigger, not a promise it stays free forever |
| DataForSEO "Live" vs "Standard" queue cost trap | **mitigated at the code level, not just policy** — Standard queue is the default in `integrations/dataforseo.ts` (`BUILD_PLAN.md` §1), not a setting someone can forget. Real dollar impact at pilot/near-term scale is small (§10) |
| Every dependency (GSC/GA4/GBP/PSI/DataForSEO/Elmo APIs) can change or sunset on someone else's timeline | accepted, ongoing — demonstrated directly: Google is sunsetting the Custom Search API entirely by Jan 1, 2027 |
| OSS foundation is young | accepted, sized — Elmo 146★/14 forks; Open Connector ~800★/6 contributors; seo-monster/crawlseo are recent |
| Google v. SerpApi litigation | **de-risked but not resolved** — July 20, 2026: most claims dismissed with prejudice; Google's Aug 10 amended complaint dropped Shopping/Maps, now hangs on two specific contested-copyright photos. Hearing Sept 29, 2026 — revisit after that date |

### Medium
| Risk | Status |
|---|---|
| DataForSEO isn't Ahrefs/Semrush-grade — a client cross-check could surface a mismatch | **elevated by evidence** — independent verification is thinner than expected (real Reddit/HN discussion largely unfindable); a named G2 reviewer specifically flags search-volume data quality. Run a 2–4 week shadow comparison against one paid competitor before any DataForSEO number ships in a client-facing report |
| AI-citation "reference rate" is inherently noisy (LLM outputs vary run-to-run, models update silently) | open — needs confidence-interval framing, not a bare percentage |
| AI-drafted content shipping without the house AI-writing-quality bar | **resolved in design** — `ai_tell_lint` runs before any draft reaches Approve |

## 7. Why v1 over-built this (kept, not deleted, per the memory system's own rule)

v1 added OpenReplay (a whole dedicated VPS, 7-service stack, ongoing patch burden) after Johnny asked "did you consider Microsoft Clarity?" — a fair question that led to a real recommendation, but **no tracker task actually requires session-replay or heatmap data**. The miss: when the rate-limit dependency on Clarity became a problem, the response was "find a better tool," not "check whether this needs to exist at all." Same root cause almost recurred across the rest of the stack — Open Connector, BullMQ, GlitchTip/Prometheus, Infisical, and the SaaS boilerplate were all being built for a multi-tenant, publicly-signed-up product that doesn't exist yet, sized for a scale (100 clients, public strangers' Google accounts) the actual next milestone (a handful of the pilot agency's own clients, internally run) doesn't have. §4's pilot/external split is the fix — applied once, in writing, to the whole stack, not patched tool-by-tool as questioned.

## 8. Decisions log

- MVP scope = Tier A only, first, on the pilot stack from §4.
- **Auth postponed to Phase 5** — pilot phase reuses the already-working Google Workspace OAuth (Testing mode); no Open Connector, no verification submission, no incremental-auth flow until there's a public signup to protect.
- **Deploy cost target = $0/month** — Oracle Always Free for the pilot; upgrade to paid infrastructure only at a real, named bottleneck (Oracle capacity/terms, or actual client-count/concurrency growth), not preemptively.
- Pilot-phase tooling is deliberately minimal, with named upgrade triggers rather than built ahead of need: cron → BullMQ when job overlap or client count makes sequential execution too slow; `.env` → Infisical when the team or environment count grows past ad-hoc management; log file+Slack → GlitchTip/Prometheus when there's real multi-service complexity to observe.
- Cost model for Tier C (once Phase 3 arrives) = agency absorbs the metered cost (DataForSEO, LLM tokens, Elmo pass-through) — no BYOK, client experience is click-and-go.
- Rank tracking ships via DataForSEO's SERP endpoint whenever Tier C is built (Phase 3) — legal risk (same DMCA theory as the live Google v. SerpApi suit) explicitly acknowledged and accepted, small-operator exposure judged acceptable.
- PR outreach / guest posting scoped to suggest-and-draft only; execution stays human; cuttable.
- Borrow OSS wherever license permits — full stack license-audited (§4); Infisical's `ee/` directory and Nango are the two pieces that need a paid license and are avoided, whenever they're actually built.

## 9. Publish safety design (relevant from Phase 4 onward — pilot Publish is self-serve/manual)

Three layers, deliberately small — a real safety net beneath a human click, not just the click itself:

1. **Bound publish token.** At Approve, generate a signed token scoped to `(tenant_id, content_id, target_platform, target_account_id)`, short TTL, single-use. No publish job runs without one.
2. **Human-visible preview naming the tenant.** The agency human sees the exact payload before it ships — and confirms via a button that says *"Publish to [Client Name]'s Google Business Profile"*, not a generic "Confirm."
3. **Server-side three-way tenant assertion, immediately before the write call.** Re-fetch the token by the content's `tenant_id`, re-fetch the target account by the same `tenant_id`, assert all three match. Any mismatch aborts loud.

Plus: single-use tokens, a per-tenant daily publish cap as a circuit breaker, an immutable audit log, and the **first real write-scope rollout runs against one low-risk, consenting client**, human-double-checked, before trusting it broadly.

## 10. Unit economics (first-pass model, pending production metering)

**Pilot phase (1–3): $0/month fixed.** No paid infrastructure exists in this phase — see §4.

**Once Tier C exists (Phase 3+), variable cost per client per month:**
| Source | Basis | Est. cost |
|---|---|---|
| DataForSEO (rank tracking + keyword/backlink gap) | ~200–300 SERP calls/month, Standard queue ($0.60/1k) | ~$0.15–0.20 |
| — same, if ever misconfigured to Live queue | confirmed exactly 3.3x Standard | ~$0.45–0.60 |
| LLM content drafting (Tier B, ~15 drafts/month) | Claude Sonnet 5, $3/$15 per M tokens | ~$0.55–0.60 |
| AI-citation tracking (Elmo, multi-provider) | ~100–160 calls/month across providers | ~$5–8 (least precisely known figure — third-party rates) |
| **Total variable** | | **~$6–9/client/month** |

**Once external infrastructure exists (Phase 5+), fixed cost returns**: main app host (~$18/mo) + object storage (~$10–20/mo) ≈ **$30–40/month total**, amortizing down as client count grows. This is the number that was previously inflated by OpenReplay's dedicated host (~$25–35/mo) — removed along with the tool.

**What this tells us**: the DataForSEO "cost trap" is real but small in absolute terms (~$30–45/month in aggregate even at 100 clients). **Elmo's AI-citation tracking is the actual cost driver**, 5–15x every other line item — and the figure to validate first once real metering exists.

## 11. Open items

1. GBP API scope tier (sensitive vs. restricted) — resolve by configuring the real scopes in Google Cloud Console directly, when Phase 5 needs it.
2. Verify per-tenant OAuth (not a shared service account) is how Phase 5's GSC/GA4 integration gets built — the capacity math depends on this being true.
3. Run a 2–4 week DataForSEO-vs-paid-competitor shadow comparison before any of its numbers reach a client-facing report (Phase 3).
4. Revisit the Google v. SerpApi risk acceptance after the Sept 29, 2026 hearing.
5. Verify Open Connector's actual token-isolation architecture (not just its license) before Phase 5 stores a real client token in it.
6. Pick the Tier A bundler — `seo-monster` vs `crawlseo` — blocks the actual first thing to build.
7. Validate the unit-economics model (§10) against real production metering once Tier C exists.
8. Build and canary-test the publish safety design (§9) against one real client before Phase 4 enables it broadly.
9. Write the concrete numeric upgrade triggers for cron→BullMQ and `.env`→Infisical (§4/§8) — "when it's too slow" isn't a trigger until it has a number attached.

## 12. Sequencing

Build and run this against **our own existing clients first**, on the pilot stack from §4 — no public signup, no stranger's Google account, no billing flow, no paid infrastructure. Blast radius stays contained to accounts we already operate, and neither the OAuth-verification clock nor any infrastructure spend starts until there's an actual reason. Prove reliability and the content-quality gate, get real per-client cost numbers from Phase 3's usage ledger, *then* externalize — and only then does Phase 5's heavier stack (§4) get built.
