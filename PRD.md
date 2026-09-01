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
     Clarity / crawler /        content or                     the draft               │  publishes it themselves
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
| UX/heatmap signal (Tier A/B input) | Microsoft Clarity Data Export API — JWT bearer token, no OAuth | free, capped 10 req/project/day, 1–3 day lookback only | confirmed — must poll-and-store, not query live |
| Content drafting | LLM (Claude) — **must pass `ai_tell_lint` before reaching Approve** | — | designed in, not yet built |
| Keyword / backlink / rank data | DataForSEO (pay-as-you-go, ~$0.60/1k SERP calls) | commercial, resale into our own product confirmed permitted by their ToS | confirmed, cost absorbed by agency |
| AI-citation / AEO tracking | `elmohq/elmo`, self-hosted, own Postgres schema, REST API, native multi-brand + white-label | MIT | confirmed |
| OAuth flows + token vault | `NangoHQ/nango` self-hosted (free to 1,000 connections; encryption key never leaves our infra) or `oomol-lab/open-connector` | Nango: Elastic License · Open Connector: license conflict between own site (AGPL-3.0) and third-party stats (Apache-2.0) — **verify LICENSE file before committing** | pending |
| General secrets (API keys, Stripe, DB creds) | Infisical, self-hosted (Postgres + Redis) | MIT | confirmed |
| Billing / auth / multi-tenant shell | Next.js SaaS boilerplate (`next-saas-stripe-starter`, `ixartz/SaaS-Boilerplate`, or `BoxyHQ`) | MIT / Apache-2.0 | pick one — pending |

## 5. Architecture

- **Modular monolith**, not microservices, at this stage — 2026 guidance is consistent on this for pre-scale SaaS.
- **One shared Postgres**, multi-tenant via `tenant_id` + row-level security. Elmo points at the same instance, separate schema — one database to operate and back up.
- **Background job queue + scheduler is mandatory**, not optional — every cadence-based tracker task (weekly/monthly) is a job, never inline request work.
- **Single Docker Compose host** to start. Kubernetes is a later-stage move once a specific bounded context proves it needs independent scaling — premature now.
- **Incremental OAuth**: base signup grants read-only scopes (GSC/GA4/GBP-readonly) only. Retainer upgrade triggers a second consent screen requesting write scopes (Google's own documented best-practice pattern). Every scope grant logged (client, scope, timestamp) to guard against permission-creep.

## 6. Risk register

### Blocking
| Risk | Failure scenario | Mitigation / status |
|---|---|---|
| Our Google OAuth app is unverified (Testing mode, 100-user cap) | Client #47 hits "app not verified" or the hard user cap at signup — the whole pitch dies on the first click | **Not actually blocking** — verification for sensitive scopes (GSC/GA4/GBP, almost certainly our tier) runs 3–10 business days if the submission is clean. Start now, in parallel with build: verify domain in Search Console, draft the Google-specific privacy policy — both free, both doable today |
| No token-custody design | A breach hands an attacker live publish-access to every client's Google Business Profile, not just our data | Solved by Nango or Open Connector (self-hosted, per-tenant isolation, encryption key never leaves our infra) + Infisical for general secrets — no custom KMS build needed |
| Multi-tenant blast radius once writes exist | A queue bug attaches client A's approved draft to client B's OAuth token → wrong content posted to a real client's live profile | Partially mitigated by Nango's built-in per-tenant isolation. **Still open**: no dry-run/staging gate designed before any publish action goes live |

### High
| Risk | Status |
|---|---|
| Clarity's GDPR posture is not automatic — default config leaves form/PII fields unmasked, requires consent-gating before load and a DPA acceptance, per client | open — needs a per-client onboarding checklist item |
| No job-scheduler idempotency/retry/dead-letter design | open — evaluate Temporal or BullMQ (research backlog) |
| Rate/quota capacity never modeled against a real client count | open — Clarity 10/day, GSC/GA4/PSI quotas, DataForSEO ~4–5s/call all need numbers run, not just limits listed |
| Every dependency (GSC/GA4/GBP/PSI/DataForSEO/Elmo APIs) can change or sunset on someone else's timeline | accepted, ongoing — demonstrated directly: Google is sunsetting the Custom Search API entirely by Jan 1, 2027 |
| OSS foundation is young | accepted, sized — Elmo 146★/14 forks; Open Connector ~800★/6 contributors; seo-monster/crawlseo are recent |

### Medium
| Risk | Status |
|---|---|
| DataForSEO isn't Ahrefs/Semrush-grade — a client cross-check could surface a mismatch | open — disclose data provenance rather than imply parity |
| AI-citation "reference rate" is inherently noisy (LLM outputs vary run-to-run, models update silently) | open — needs confidence-interval framing, not a bare percentage |
| AI-drafted content shipping without the house AI-writing-quality bar | **resolved in design** — `ai_tell_lint` runs before any draft reaches Approve |

## 7. Decisions log

- MVP scope = Tier A only, first.
- Cost model = agency absorbs Tier C's metered cost (DataForSEO, LLM tokens, Elmo pass-through) — no BYOK, client experience is click-and-go.
- Rank tracking ships in v1 via DataForSEO's SERP endpoint. Legal risk (same DMCA theory as the live Google v. SerpApi suit) explicitly acknowledged and accepted — small-operator exposure judged acceptable.
- PR outreach / guest posting scoped to suggest-and-draft only; execution stays human; cuttable from v1.
- OAuth friction accepted as essential, not a blocker.
- Borrow OSS wherever license permits — confirmed clear for MIT/Apache pieces; Open Connector gated on resolving its license-file discrepancy first.

## 8. Open items

1. Nango vs. Open Connector — pending direct check of Open Connector's actual `LICENSE` file (site says AGPL-3.0, third-party stats say Apache-2.0).
2. GBP API scope tier (sensitive vs. restricted) — resolve by configuring the real scopes in Google Cloud Console directly, not further search.
3. Job-scheduler idempotency/retry design — unresolved, research backlog.
4. Quota/capacity math against a real client count — not yet run.
5. Clarity consent/masking rollout process per client — not yet designed.

## 9. Sequencing

Build and run this against WE-Viral's **own existing clients first** — no public signup, no stranger's Google account, no billing flow. Blast radius stays contained to accounts we already operate, and the OAuth-verification clock isn't even running yet since there's no public consent screen. Prove reliability and the content-quality gate, get real per-client cost numbers, *then* externalize. Start Google verification prep now regardless — its lead time is fixed no matter when we build the rest.
