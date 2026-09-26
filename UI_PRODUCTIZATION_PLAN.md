# UI & Productization Plan

Companion to `PRD.md` (product scope) and `BUILD_PLAN.md` (infra/phases). This doc owns
what neither of those does: client-facing UI/IA, the OSS feature-research findings and
their scope, and cross-cutting productization decisions made outside a single phase.

**Doc ownership map** (so nothing gets scattered again):
| Doc | Owns |
|---|---|
| `PRD.md` | Product scope, decisions log |
| `BUILD_PLAN.md` | Infra, data model, phases |
| `3EO_Progress_vs_Plan.xlsx` | Task-level tracking, tracker cross-reference |
| System Blueprint (HTML artifact) | Live system snapshot — what's running right now |
| **This doc** | UI/IA, OSS research, Extension 2 scope, cross-phase infra evaluations |

---

## Current status (read this first when resuming)

**As of 2026-09-27.** Two things are genuinely still open, not yet locked:

1. **AI-citation data source (Hetzner vs Bright Data vs DataForSEO)** — under active,
   evidence-based comparison. See "Infra: AI-citation data source" below. **Not decided yet.**
   Next step: fair, cost-matched comparison across a real CDP baseline (never actually run),
   Bright Data's Browser API (env var `BRIGHTDATA_BROWSER_WSS_ENDPOINT` added to `.env`,
   awaiting value), and a cheaper DataForSEO model (`o4-mini`/`gpt-5-nano` instead of the
   `gpt-5.4` used in the first test, which cost $0.07/call — too expensive to assume as the
   production default without a cheaper-tier comparison).
2. **Deployment platform for the future client-facing app** — Vercel recommended, not locked.

Everything else below (nav/IA, pillar retagging, OSS feature scope) reflects real discussion
and is ready to build against once we return to it — it is NOT blocked on the infra question.

---

## 1. Navigation & information architecture

**Primary nav: pillar-first**, not the tracker's own build-order waterfall (Monitor & Audit →
Research & Strategy → Execution → Deliverables → Reporting). Real precedent checked before
deciding this (GSC, GA4, Elmo's own actual shipped routes — see §3): none of them use a
workflow-stage waterfall as primary nav; they organize by distinct named report/feature type.
GA4's Life-cycle nav looks like a funnel but mirrors the *client's* journey, not the *vendor's*
build process — that distinction is why our own tracker's waterfall doesn't transplant as nav.

**Locked structure**: Overview / SEO / AEO / GEO / Reports, plus a separate Account+Brand
settings area (see §3).

**Reading order within a pillar page** (this is where the waterfall logic actually lives —
as page layout, not nav):
1. Attention (open findings by severity — merges the tracker's "Monitor & Audit" +
   "Reporting & Measurement" concerns, which are the same client question: "what needs
   a look right now")
2. Trends (metric charts)
3. In progress (artifacts/approval queue)
4. Recent deliverables (filtered preview, links to global Reports — not duplicated data)
5. Strategy inputs (small config summary card, links to Brand Settings — not a full section)

**Per-pillar sub-nav** (named after what the data actually is, scaled to real content volume
per pillar — mirrors GSC's Performance/Indexing/Experience/Links pattern and Elmo's own
Citations/SoV/Visibility pattern):

- **SEO** (deepest — ~14 tasks): Search Performance, Technical Health, Core Web Vitals,
  Rankings, Backlinks (+ `backlink-list`, retagged — see §2), Keywords, Content Health,
  Competitors, **Realtime** (GA4 live view — see §4)
- **AEO** (~9 tasks): Crawler & Discoverability, Structured Data, Images/Alt Text,
  Direct Answers, **AI Overview Appearances** (GSC generative-search breakdown — see §4)
- **GEO**: Citations, Share of Voice, Visibility, **Opportunities**, **Query Fan-out**,
  Prompts — this is a direct mirror of Elmo's own shipped nav, since that's literally
  the capability we ported. Greyed/coming-soon on any sub-tab still thin on real data,
  same treatment as Extension 1 (see BUILD_PLAN.md §4b), not hidden entirely — real
  positioning value in showing "we do GEO too" even before it's deep.

## 2. Pillar re-tagging (real code fix, not just a UI decision)

Found while comparing our `tasks.pillar` values against how the WE-Viral tracker itself
already categorizes the same work:

- `ai-citation-tracking` (TSK-015) and `ai-citation-setup-suggestion` (TSK-034): currently
  tagged `AEO` in the `tasks` table, but this is textbook **GEO** (Generative Engine
  Optimization — presence *inside* generative AI outputs), not AEO (Answer Engine
  Optimization — structured markup/featured snippets/direct answers). The WE-Viral
  tracker's own TSK-013/015/023 rows already call this GEO. **Action: re-tag both to GEO.**
- `backlink-list` (DEL-004): currently tagged `GEO`, but it's a plain backlink deliverable
  (from DataForSEO), not AI-citation work. **Action: re-tag to SEO**, grouped with
  `backlink-audit`.

Net effect: GEO becomes a clean, coherent pillar (matches Elmo's actual scope exactly)
instead of one real task (`backlink-list`) plus two mis-tagged ones. **Not yet applied to
the DB or a migration** — this is scoped, not built, pending the nav lock.

## 3. Account/Brand model (from real precedent, not invented)

Checked Elmo's actual shipped route structure (`KaushikSaurabh/elmo`, our own fork of
`elmohq/elmo`) — real production code, not guessed:

```
app/org/$org/                          org (account) level
  settings/{api-keys,billing,brands,members,index}
  brand/$brand/                        brand (tenant) level
    {index,citations,opportunities,query-fan-out,share-of-voice,visibility}
    prompts/{index,$promptId,edit}
    settings/{brand,competitors,llms,prompts,index}
reports/{index,render/$reportId}       global, separate from per-brand nav
admin/{index,tools,workflows}          internal-only, separate again
```

GA4's Admin (gear icon) independently converges on the same account/property settings
split — two unrelated real products agreeing is real signal, not coincidence.

**Adopted directly**: two-level **Org → Brand** hierarchy (matches our `tenants` model,
but raises a real open question — does a 3EO client ever need multiple brands under one
account, like Elmo's own model? **Not decided**, worth raising before Phase 5's data model
is finalized, not assumed either way). Two-tier settings: Account (billing via Stripe
portal, members, API keys, brand list) vs. Brand (site/GSC/GA4 linking, competitors,
tracked LLMs, prompts — each its own dedicated settings page, not one giant form).

**`apps/status` stays internal-only permanently** (already recorded in `BUILD_PLAN.md`,
Johnny's call 2026-09-26) — it is not the future client-facing surface.

## 4. Cheap additions (existing API clients, new methods only — not new infra)

Approved for build:
- **GA4 Realtime** — `ga4.ts` needs one new client method (`runRealtimeReport`, separate
  from the existing `runReport`-based `fetchAnalytics`). Same auth already in place.
  Placement: small "live now" widget on Overview + full tab under SEO.
- **GSC AI Overview / generative-search appearance breakdown** — needs a `searchAppearance`
  dimension/filter added to `gsc.ts`'s existing search-analytics call. Placement: AEO pillar
  (conceptually AEO/GEO territory — being cited in generative results — even though the API
  call is GSC's; organize by what question it answers the client, not by data source, same
  principle as the pillar re-tag in §2).

## 5. OSS research: findings and scope

Researched (real projects, verified via GitHub/docs, not guessed): GetCito, Canonry, Gego,
Lettertrace, OpenGEO Platform, Genwolf (`OskarWieckowicz/genwolf-oss`), geo-aeo-tracker
(`danishashko/geo-aeo-tracker`). **Integrity flag**: several of these repos (multiple
`geo-aeo-tracker` forks, multiple `GetCito` mirrors) share verbatim identical descriptions
across unrelated GitHub accounts — real signal this niche is full of templated/low-effort
clones. Borrowing feature *ideas* from them is fine; borrowing actual *code* needs real
scrutiny first, unlike our own proven Elmo port.

**Approved for real build now** (not Extension 2 — scope these alongside the nav lock):
- **Opportunities view** — `ai-citation-setup-suggestion` already produces this exact output
  today (competitors/prompts/aliases as a `finding`). Mostly UI-wiring, not new backend work.
- **Query Fan-out** — Elmo already built this (`query-fan-out.tsx` + backend). Likely
  portable, same pattern as how the CDP capture engine itself was ported. Import/develop/merge.

**Existing-feature improvements** (fix/extend what we have, not new task modules):
- `ai-crawler-audit` is static-only (checks robots.txt *permission*). Canonry ingests real
  server logs to confirm GPTBot/ClaudeBot/PerplexityBot actually visited. Stronger claim to
  make to a client than "not blocked" — bounded addition to an existing task.
- `ai-citation-tracking` only tracks pre-configured competitors. Lettertrace surfaces
  *unlisted* competitors AI answers already name. Plausible extension to our existing
  `toVisibilityMetrics`/rollup logic in `helpers.ts`, using data already captured.
- **`llms.txt`/`llms-full.txt` presence check** — closes a gap already logged as "Scoped, no
  committed phase" in the Infra Files tracker sheet. Cheap, validated by geo-aeo-tracker's
  own AEO Audit tab, ready to build into `ai-discovery-files-audit`.
- **BLUF density** (bottom-line-up-front — does content state its answer immediately) as a
  scored content-quality signal, from geo-aeo-tracker's AEO Audit. Folds into
  `on-page-content-health`/`direct-answer-optimization`.
- **Drift alerts on metric swings**, not just task failures — small extension to the alerting
  pipeline we already built (Telegram/heartbeat), from geo-aeo-tracker's "drift alerts."
- **Geo-scoped visibility by country** — we already store `location_code` per tenant for
  DataForSEO; breaking down citation visibility the same way reuses existing config.
- **Platform coverage gap**: our CDP capture covers ChatGPT/Claude/Perplexity/Google AI Mode
  (4). Copilot and Grok appear in nearly every competitor/OSS tool found. Worth checking
  cost/effort before committing either way — not yet evaluated.

**Extension 2** (new scope, genuinely new build — greyed/coming-soon in UI until built):
- Persona Fan-Out (prompt variants by role — CMO/Founder/etc., from geo-aeo-tracker)
- Niche Explorer — **check for overlap with `ai-citation-setup-suggestion`'s existing
  `suggestedPrompts` output before assuming this is new work** — not yet checked
- Citation Opportunities with outreach briefs (extends the approved Opportunities view
  with an actionable "what to do about it" layer)
- Competitor Battlecards (AI-generated side-by-side strengths/weaknesses)
- Composite 0–100 health/synthesis score (methodology precedent: geo-aeo-tracker's
  6-stage SRO pipeline) — relevant to the Overview page's "lead with synthesis" design
- Agent-first / MCP data access (from Canonry — expose a client's own findings/metrics to
  *their* coding agent directly, not just a dashboard) — genuine differentiation angle
- Custom explore/pivot builder (GA4's Explore pattern)
- Behavioral analytics (session replay/heatmaps) — **use OSS (PostHog, self-hostable),
  do not build in-house**

**Considered and rejected**: GA4-style Realtime as a *standalone heavyweight feature* was
initially rejected, then correctly reversed (see §4) once the marginal-cost reasoning was
applied properly — kept here as a record of the correction, not a live open item.

## 6. Infra: AI-citation data source (Hetzner vs Bright Data vs DataForSEO)

**Status: unresolved, comparison in progress.** Do not treat any of this as locked.

**Why this matters beyond one task**: the *only* reason a persistent VPS (Hetzner) was ever
planned was to hold a persistent logged-in Chrome session for CDP capture — Postgres is
already on Supabase, the runner already runs on ephemeral GitLab CI, `apps/status` was never
deployed persistently either. If a managed API fully replaces self-hosted CDP capture, the
entire Hetzner line item in Platform Infrastructure becomes unnecessary, not just deferred.
**This is conditional on the actual decision below, not yet a fact.**

**Findings so far**:
- **DataForSEO** (`llm_responses` live endpoint) — real test call, `gpt-5.4` +
  `web_search: true`, produced **22 real citation annotations** with genuine URLs/titles,
  including OpenAI's own `?utm_source=openai` attribution tag — confirmed this is the real
  ChatGPT product's citation mechanism, not a synthetic approximation. Cost: **$0.07/call**
  at this model tier — too expensive to assume as the production default without testing a
  cheaper tier (`o4-mini`/`gpt-5-nano`, both confirmed to support `web_search`). Endpoints
  confirmed to exist (not yet citation-quality-verified like ChatGPT was) for Claude (14
  models), Perplexity (3 models), Gemini (12 models); Google AI Mode covered by a separate,
  already-confirmed SERP endpoint (`serp/google/ai_mode/live/advanced`, explicitly returns
  citations). Already have a working, billed DataForSEO account — zero new vendor.
- **Bright Data, Datasets API** (`/datasets/v3/trigger`, dataset-based scraping) — real test
  attempted, blocked: `"Customer is not active"` (HTTP 400) — a KYC/business-verification
  gate, not a technical failure. Real friction DataForSEO didn't have.
  we don't need it for its own sake — it was just the access mechanism (Johnny, 2026-09-26).
- **Bright Data, Browser API** (Puppeteer/Playwright/Selenium-compatible remote Chrome) —
  **not yet tested.** `BRIGHTDATA_BROWSER_WSS_ENDPOINT` added to `.env` (empty, awaiting
  value from the dashboard's Browser API zone Overview tab — exact connection-string format
  not independently verified via docs fetch, should be copied directly from the dashboard,
  not reconstructed from memory). This could let our *own* already-built CDP capture code
  run against a remote, unblocked browser instead of self-hosting one on Hetzner — a
  meaningfully different option than either the Datasets API or DataForSEO's text-only API.
- **Our own CDP capture (self-hosted baseline)** — **never actually run live for this
  comparison.** Real gap flagged directly (Johnny, 2026-09-26): declaring any winner without
  this baseline is premature. Needs a real headless-disabled/CDP-debug Chrome instance
  (headless mode confirmed insufficient for this — noted directly), same test prompt, and a
  cost/model tier matched to whatever we test on the API side, for a fair comparison.

**Next step** (not yet executed): run all three — DataForSEO on a cheaper model, Bright
Data's Browser API once the endpoint value is in `.env`, and our own CDP capture on a real
debug-mode Chrome instance — on the *same* prompt, at a *matched* cost/model tier, before
deciding anything.

## 7. Deployment platform (tentative, not locked)

- **Vercel** recommended for the future client-facing app — matches the Next.js plan already
  in `BUILD_PLAN.md`, zero-config, fits our already-serverless/tick-based architecture.
- Keep **GitLab CI** for the runner — already proven, no reason to move it.
- **Cloudflare** Pages/Workers — legitimate cheaper alternative, worth weighing when actually
  building the app, not urgent now.
- **GoDaddy/Hostinger** — explicitly not recommended. Consumer/shared hosting, not built for
  a TypeScript monorepo with real CI/CD and preview deployments.
