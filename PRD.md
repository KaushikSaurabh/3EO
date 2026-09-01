# SEO / AEO / GEO Ops Automation — Product Plan

Status: Draft v1 · 2026-09-01 · Owner: Johnny (WE-Viral)

Source of truth for the automation-app extension of this repo's ops tracker (`Worksheet _ AEO_GEO_SEO _ WE-Viral.xlsx`). Rendered version: `docs/product-plan.html`.

## 1. Origin & what changed

Started as: "an app where a user signs up, enters a client name, selects tasks or the full suite, we bill them, the app executes everything and hands back reports." After a plausibility pass, that pitch doesn't survive contact with reality unchanged — about a third of the 29-task tracker depends on data or relationships no software can automate (proprietary backlink/keyword indexes, PR outreach, guest-post pitching), and one of the most valuable pieces (SERP rank tracking) sits inside live, unresolved litigation (Google v. SerpApi, DMCA §1201 anti-circumvention claims, filed Dec 2025).

What survived: a real, sellable pipeline that automates as much as free/OSS tooling honestly allows, is explicit about where a human has to sit, and reuses mature open-source instead of building infrastructure from scratch.

## 2. The pipeline

```
Analyze (fully automatic)  →  Draft (fully automatic)  →  Approve (human, one click)  →  Publish
     GSC / GA4 / PSI /          LLM writes the                 client approves         ┌─ self-serve: client
     OpenReplay / crawler /     content or                     the draft               │  publishes it themselves
     DataForSEO / Elmo          recommendation                                          └─ retainer: agency human
                                                                                            publishes via elevated
                                                                                            write-scope OAuth
```

Approve is the only mandatory human step. Publish branches by tier — self-serve clients keep publish control, retainer clients pay for an agency human to execute it using write access we hold under incremental OAuth.

## 3. Task tiering (from the 29-task tracker)

| Tier | Count | Automatable? | Examples |
|---|---|---|---|
| **A — Autopilot** | 10 | Fully, on free official APIs, zero legal risk | GSC health, GA4 analysis, CWV/PSI, sitemap, schema validation, AI-crawler audit, monthly report compile |
| **B — Assisted** | 7 | AI drafts, human (client) approves before anything ships | Alt text, internal-linking suggestions, on-page rewrites, AEO restructuring, blog drafts, GBP post copy, entity updates |
| **C — Data/relationship-dependent** | 12 | Needs paid data (DataForSEO) or is genuinely human labor | Keyword/backlink gap, toxic-backlink ID, rank tracking, AI-citation tracking, PR outreach, guest-post pitching |

Tier C PR/guest-posting tasks are scoped down to *suggest + draft content*, not execute — outreach stays human, and this piece is explicitly cuttable from v1 if it slows launch.

## 4. Tooling decisions

| Capability | Tool | License | Status |
|---|---|---|---|
| GSC + GA4 + PSI/CrUX + sitemap | official Google APIs, or `avansaber/seo-monster` / `crawlseo/crawlseo` as a bundled foundation | free / MIT | pick one bundler — pending |
| Site crawl / technical audit | `puneetindersingh/open-seo-crawler` | MIT | confirmed |
| Content drafting | LLM (Claude) — **must pass `ai_tell_lint` before reaching Approve** | — | designed in, not yet built |
| Keyword / backlink / rank data | DataForSEO (pay-as-you-go, ~$0.60/1k SERP calls) | commercial, resale into our own product confirmed permitted by their ToS | confirmed, cost absorbed by agency |
| AI-citation / AEO tracking | `elmohq/elmo`, self-hosted, own Postgres schema, REST API, native multi-brand + white-label | MIT | confirmed |
| OAuth flows + token vault | `oomol-lab/open-connector`, self-hosted | Apache-2.0 (confirmed from repo `LICENSE.txt` — the AGPL-3.0 claim on the project's own site is stale/wrong) | confirmed — **not Nango**: Nango's actual license (Elastic License 2.0) explicitly bars "providing the software to third parties as a hosted or managed service" exposing its functionality — exactly our use case |
| Background job scheduler | BullMQ (Redis) + a custom `job_run_steps` idempotency table + Flow Producer for step DAGs | MIT | confirmed — not Temporal (best-in-class idempotency, but a 30+ table Postgres schema and ops maturity we don't have); not Windmill (AGPL "re-expose to users" clause is a live legal question for a client-facing product) or Inngest (SSPL, avoidable ambiguity) |
| Error tracking / observability | GlitchTip (Sentry-wire-compatible) + Prometheus/Grafana | MIT / Apache-2.0 | confirmed — self-hosted Sentry needs 16GB RAM and 40+ containers, not viable on one host |
| Postgres backup / DR | WAL-G + object storage + a **scheduled, automated restore-test job** | Apache-2.0 | confirmed — not pgBackRest, which was archived April 2026 (unmaintained, no further security patches) |
| UX/heatmap signal | **OpenReplay, self-hosted** — not Microsoft Clarity | AGPLv3 + MIT (core); proprietary `ee/` only for SSO/RBAC/audit, not used | confirmed — full session replay, heatmaps, rage/dead-click detection, funnels/journeys all in the free tier. Eliminates the third-party rate-limit dependency entirely (no 10 req/day cap, no 1–3 day lookback, real backfill) at the cost of owning a 7-service stack (Postgres, ClickHouse, Kafka, Redis, S3-compatible storage) on its own dedicated VPS, 16GB+ RAM, not co-located with the main app |
| Consent gating (now for OpenReplay) | Klaro, self-hosted, per client site | BSD-3-Clause | confirmed — GDPR consent-before-load applies to any session-recording tool, self-hosted or not; gates OpenReplay's client script instead of Clarity's |
| General secrets (API keys, Stripe, DB creds) | Infisical, self-hosted (Postgres + Redis) | MIT core / proprietary `ee/` directory needs a paid seat license | confirmed — stay out of `ee/` |
| Billing / auth / multi-tenant shell | `mickasmt/next-saas-stripe-starter` | MIT | confirmed |

## 5. Architecture

- **Modular monolith**, not microservices, at this stage — 2026 guidance is consistent on this for pre-scale SaaS.
- **One shared Postgres**, multi-tenant via `tenant_id` + row-level security. Elmo points at the same instance, separate schema — one database to operate and back up.
- **OpenReplay is the one exception to "single host"** — its 7-service stack (own Postgres/ClickHouse/Kafka/Redis/storage) runs on its own dedicated VPS, not co-located with the app host. The app's job worker calls its API to pull session/heatmap data in, same pattern as Elmo.
- **Background job queue + scheduler is mandatory**, not optional — every cadence-based tracker task (weekly/monthly) is a job, never inline request work.
- **Single Docker Compose host** to start. Kubernetes is a later-stage move once a specific bounded context proves it needs independent scaling — premature now.
- **Incremental OAuth**: base signup grants read-only scopes (GSC/GA4/GBP-readonly) only. Retainer upgrade triggers a second consent screen requesting write scopes (Google's own documented best-practice pattern). Every scope grant logged (client, scope, timestamp) to guard against permission-creep.

## 6. Risk register

### Blocking
| Risk | Failure scenario | Mitigation / status |
|---|---|---|
| Our Google OAuth app is unverified (Testing mode, 100-user cap) | Client #47 hits "app not verified" or the hard user cap at signup — the whole pitch dies on the first click | **Not actually blocking** — verification for sensitive scopes (GSC/GA4/GBP, almost certainly our tier) runs 3–10 business days if the submission is clean. Start now, in parallel with build: verify domain in Search Console, draft the Google-specific privacy policy — both free, both doable today |
| No token-custody design | A breach hands an attacker live publish-access to every client's Google Business Profile, not just our data | Open Connector (self-hosted) + Infisical for general secrets — no custom KMS build needed. **Caveat**: we audited Open Connector's *license*, not its security architecture — Nango's per-tenant isolation and never-leaves-our-infra encryption key were explicit, verified product claims; Open Connector's equivalent hasn't been directly confirmed. Verify before storing a single real token in it |
| Multi-tenant blast radius once writes exist | A queue bug attaches client A's approved draft to client B's OAuth token → wrong content posted to a real client's live profile | **Resolved in design** — bound single-use publish token + human-visible tenant-named confirm + server-side three-way tenant assertion before any write call, see §9. Still needs building and a canary rollout on one client before trusting it broadly |

### High
| Risk | Status |
|---|---|
| Session-recording GDPR posture is not automatic — form/PII fields need explicit masking, consent-gating before load and a DPA-equivalent policy, per client | **resolved in design** — Klaro (BSD-3) gates the OpenReplay script per site; enforcement precedent (Oct 31, 2025, per Microsoft's own consent-mode rollout) means this is a live obligation, not a future one |
| OpenReplay self-hosting ops burden | **accepted, real** — 7-service stack (Postgres, ClickHouse, Kafka, Redis, S3-compatible storage, API, Go microservices), needs its own dedicated VPS at 16GB+ RAM (the documented 8GB figure is a bare floor), ~4–8 week upgrade cadence becomes our burden instead of Microsoft's. Chosen deliberately over Clarity to eliminate the third-party rate-limit/auth dependency — pilot on one dedicated box with a handful of clients before full rollout, and set an explicit retention window immediately rather than trusting defaults |
| No job-scheduler idempotency/retry/dead-letter design | **resolved in design** — BullMQ + a `job_run_steps` table (tenant, cadence run, step, status, idempotency key) + Flow Producer DAG + a reconciler job for stuck steps. Still needs building (~100–150 lines), but the design question is closed |
| Rate/quota capacity never modeled against a real client count | **resolved** — GSC/GA4/PSI do not break at 100 clients if per-tenant OAuth is actually implemented (verify the build matches the intent — a shared service account instead would reintroduce a per-user QPM bottleneck) |
| DataForSEO "Live" vs "Standard" queue cost trap | **new, open** — defaulting rank-tracking to the Live priority queue is a documented ~3.3x cost multiplier; at 100 clients this is a linear, invisible margin leak from one wrong default, not a one-off mistake |
| Every dependency (GSC/GA4/GBP/PSI/DataForSEO/Elmo APIs) can change or sunset on someone else's timeline | accepted, ongoing — demonstrated directly: Google is sunsetting the Custom Search API entirely by Jan 1, 2027 |
| OSS foundation is young | accepted, sized — Elmo 146★/14 forks; Open Connector ~800★/6 contributors; seo-monster/crawlseo are recent |
| Google v. SerpApi litigation | **de-risked but not resolved** — July 20, 2026: most claims dismissed with prejudice; Google's Aug 10 amended complaint dropped Shopping/Maps, now hangs on two specific contested-copyright photos. Hearing Sept 29, 2026 — revisit after that date |
| GA4 also needs Google Consent Mode v2 signals for EEA/UK/Switzerland traffic — only OpenReplay's consent-gating was designed | **new, open** — GA4 is Tier A, day-one, every client; this is earlier and more universal than the OpenReplay gap it was found alongside. Klaro (already adopted for OpenReplay) supports Consent Mode v2 signal shapes natively — extending it to also gate GA4 is likely small, but hasn't been designed or confirmed |

### Medium
| Risk | Status |
|---|---|
| DataForSEO isn't Ahrefs/Semrush-grade — a client cross-check could surface a mismatch | **elevated by evidence** — independent verification is thinner than expected (real Reddit/HN discussion largely unfindable); a named G2 reviewer specifically flags search-volume data quality. Run a 2–4 week shadow comparison against one paid competitor before any DataForSEO number ships in a client-facing report |
| AI-citation "reference rate" is inherently noisy (LLM outputs vary run-to-run, models update silently) | open — needs confidence-interval framing, not a bare percentage |
| AI-drafted content shipping without the house AI-writing-quality bar | **resolved in design** — `ai_tell_lint` runs before any draft reaches Approve |

## 7. Decisions log

- MVP scope = Tier A only, first.
- Cost model = agency absorbs Tier C's metered cost (DataForSEO, LLM tokens, Elmo pass-through) — no BYOK, client experience is click-and-go.
- Rank tracking ships via DataForSEO's SERP endpoint **whenever Tier C is built** — this is a Tier C task, not part of the Tier-A MVP; "ships in v1" in earlier notes meant "included once we get there," not "in the first release." Legal risk (same DMCA theory as the live Google v. SerpApi suit) explicitly acknowledged and accepted — small-operator exposure judged acceptable.
- PR outreach / guest posting scoped to suggest-and-draft only; execution stays human; cuttable from v1.
- OAuth friction accepted as essential, not a blocker.
- Borrow OSS wherever license permits — confirmed clear for MIT/Apache pieces. Full stack license-audited: Open Connector, Elmo, seo-monster, crawlseo, open-seo-crawler, BullMQ, GlitchTip, WAL-G, Klaro, OpenReplay's core, the SaaS boilerplate, and Infisical's core are all clean; Infisical's `ee/` directory and Nango are the two pieces that need a paid license and are avoided.
- UX/heatmap signal = self-hosted OpenReplay, not Microsoft Clarity — explicitly chosen to eliminate the third-party rate-limit/auth dependency, accepting real self-hosting ops cost (own dedicated VPS) in exchange. Evaluated and rejected PostHog (multi-tenancy gated to paid tier) and Matomo (heatmap/replay is a separate paid plugin regardless of self-hosting).

## 8. Open items

1. GBP API scope tier (sensitive vs. restricted) — resolve by configuring the real scopes in Google Cloud Console directly, not further search.
2. Build the `job_run_steps` idempotency layer on top of BullMQ (design resolved, implementation pending).
3. Verify per-tenant OAuth (not a shared service account) is actually how GSC/GA4 integration gets built — the capacity math depends on this being true, not just intended.
4. Run a 2–4 week DataForSEO-vs-paid-competitor shadow comparison before any of its numbers reach a client-facing report.
5. Pilot OpenReplay on one dedicated VPS with a handful of client sites; measure real per-session storage growth (no official figure exists) before committing a storage budget; set an explicit retention window immediately rather than trusting defaults.
6. Revisit the Google v. SerpApi risk acceptance after the Sept 29, 2026 hearing.
7. Verify Open Connector's actual token-isolation architecture (not just its license) before storing real client tokens in it.
8. Extend Klaro's consent-gating to cover GA4 (Consent Mode v2), not just OpenReplay.
9. Pick the Tier A bundler — `seo-monster` vs `crawlseo` — this blocks the actual first thing to build.
10. Validate the unit-economics model (§10) against real production metering, especially Elmo's multi-provider cost (least precisely known figure) and DataForSEO's Labs endpoints (not priced here, only its SERP endpoint was).
11. Build and canary-test the publish safety design (§9) against one real client before enabling it broadly.

## 9. Publish safety design (closes the last Blocking risk)

Three layers, deliberately small — not overbuilt, but a real safety net beneath a human click, not just a human click:

1. **Bound publish token.** At Approve, generate a signed token scoped to `(tenant_id, content_id, target_platform, target_account_id)`, short TTL, single-use. No publish job runs without one.
2. **Human-visible preview naming the tenant.** The agency human sees the exact payload before it ships — and confirms via a button that says *"Publish to [Client Name]'s Google Business Profile"*, not a generic "Confirm." The client's name in the confirm action is the human sanity check.
3. **Server-side three-way tenant assertion, immediately before the write call.** The job independently re-fetches the OAuth token by the content's `tenant_id`, re-fetches the target account ID from our own DB by the same `tenant_id`, and asserts token-tenant == content-tenant == account-tenant. Any mismatch aborts loud — this is the technical net under the human step, so a UI bug or a rushed click still can't cross a tenant boundary silently.

Plus: the token is single-use (blocks a retried job from double-posting), a per-tenant daily publish cap acts as a circuit breaker if something misfires repeatedly, every attempt (blocked or successful) is logged immutably, and the **first real write-scope rollout runs against one low-risk, consenting client**, human-double-checked alongside the automation, before trusting it broadly.

## 10. Unit economics (first-pass model, pending production metering)

Built from published rate cards (DataForSEO's own pricing page, Anthropic's current API pricing, Hetzner's current cloud pricing) — not yet validated against real measured usage. Directional, not final.

**Fixed infrastructure** (amortizes across all clients):
| Item | Est. monthly cost |
|---|---|
| Main app host (Docker Compose, ~8 vCPU/16GB) | ~$18 |
| OpenReplay dedicated host (its 7-service stack, 16GB+) | ~$25–35 |
| Object storage (backups + session recordings) | ~$10–20 |
| **Total fixed** | **~$55–75/month** |

**Variable, per client per month:**
| Source | Basis | Est. cost |
|---|---|---|
| DataForSEO (Tier C: rank tracking + keyword/backlink gap) | ~200–300 SERP calls/month at Standard queue ($0.60/1k) | **~$0.15–0.20** |
| — same, if misconfigured to Live queue (the flagged cost trap) | same volume at $2.00/1k (confirmed exactly 3.3x Standard) | ~$0.45–0.60 |
| LLM content drafting (Tier B, ~15 drafts/month) | Claude Sonnet 5, $3/$15 per M tokens, ~5k in / 1.5k out per draft | **~$0.55–0.60** |
| AI-citation tracking (Elmo, multi-provider prompt checks) | ~100–160 calls/month across ChatGPT/Perplexity/Gemini/Copilot at comparable per-call rates | **~$5–8** (least precisely known — third-party rates, not ours) |
| **Total variable** | | **~$6–9/client/month** |

**All-in, at scale**: ~$14.50/client/month at 10 clients (fixed cost dominates), dropping to **~$7.75–10/client/month at 100 clients** as fixed infrastructure amortizes.

**What this actually tells us**: the earlier "DataForSEO cost trap" concern, while directionally correct (Live-queue is confirmed exactly 3.3x Standard), is smaller in absolute terms than it sounded — at these volumes it's a $0.30–0.45/client/month difference, roughly $30–45/month in aggregate at 100 clients, not the "hundreds of dollars" impression the qualitative framing left. **The real cost driver is Elmo's AI-citation tracking**, not DataForSEO — its multi-provider LLM calls are 5–15x every other line item combined. If pricing this to clients anywhere near typical agency-retainer rates, margin looks healthy — but confirm with real metering before trusting it, especially the Elmo figure and DataForSEO's Labs (keyword/backlink) endpoints, which weren't priced as precisely as the SERP endpoint here.

## 11. Sequencing

Build and run this against WE-Viral's **own existing clients first** — no public signup, no stranger's Google account, no billing flow. Blast radius stays contained to accounts we already operate, and the OAuth-verification clock isn't even running yet since there's no public consent screen. Prove reliability and the content-quality gate, get real per-client cost numbers, *then* externalize. Start Google verification prep now regardless — its lead time is fixed no matter when we build the rest.
