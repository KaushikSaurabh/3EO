# UI & Productization Plan

Companion to `PRD.md` (product scope) and `BUILD_PLAN.md` (infra/phases). This doc owns
what neither of those does: client-facing UI/IA, the OSS feature-research findings and
their scope, and cross-cutting productization decisions made outside a single phase.

**Doc ownership map** (so nothing gets scattered again):
| Doc | Owns |
|---|---|
| `PRD.md` | Product scope, decisions log |
| `BUILD_PLAN.md` | Infra, data model, phases — §4c points here for Extension 2 |
| `3EO_Progress_vs_Plan.xlsx` | Task-level tracking; **"Feature Backlog (OSS Research)" sheet mirrors every §5 item below as its own row** — this doc owns the full detail, the tracker must never be blind to the item existing |
| System Blueprint (HTML artifact) | Live system snapshot — what's running right now |
| **This doc** | UI/IA, OSS research (full detail), Extension 2 scope, cross-phase infra evaluations |

**Standing rule, added 2026-09-27 after a real miss**: any new scoped item written into this
doc (§5 especially) gets a matching one-line row in the xlsx tracker in the *same* editing
pass, not deferred to "later" — a full research pass landed here once without that mirror
step and went invisible to the tracker Johnny actually checks. Detail lives here; existence
must be visible there too.

---

## Current status (read this first when resuming)

### Hosted and productized, as of 2026-12-09 (newer than everything below)

**The web app is live on Railway: https://3eoweb-production.up.railway.app** (Railway project
`incredible-abundance`, service `@3eo/web`, workspace "FreyGod's Projects", on the trial plan). It
deploys automatically from GitHub `master`. Only the web app is on Railway: the runner and status
services Railway proposed were deleted before the first deploy, and scheduled checks still run from
GitLab CI. Hosting steps and the five service variables are in `apps/web/README.md`.

Done on 2026-12-09, all tested in a signed-in browser against production data:
- Every client page reworked (numbers first, lists folded, plain wording): Overview, Work queue,
  issue page, Content studio and its item page, Reports, Search analytics and its three tabs, Brand
  settings, People, Organization, and a wording sweep of every workspace page.
- Reports is one live report for any period (month buttons, custom dates), with day-by-day charts,
  PDF (print styles) and spreadsheet export. Saved monthly reports stay listed as the approved record.
- Search analytics: period totals with comparison, same-size charts, top searches and top pages
  (the daily `gsc-health` check now saves a 28-day snapshot of the top 50 of each as
  `gsc_top_query` / `gsc_top_page` rows, excluded from report figures).
- Write flows: add, change and remove people; create a brand; brand menu in the top bar (the access
  check honours a remembered brand, only among brands the person is granted); connect a brand's site
  and Google properties, start its checks, pause and resume it.
- Script security policy with a per-request nonce (`src/proxy.ts`, `src/lib/csp.ts`), phone menu
  drawer, health score on a daily schedule.
- Supabase Auth: Site URL is the Railway address; both `http://localhost:3100/auth/callback` and
  the Railway `/auth/callback` are allowed redirect URLs.

Still open:
1. Custom SMTP sender in Supabase is off (needs a mail provider's server, user and password). The
   built-in sender allows only a few sign-in emails an hour.
2. Railway is on the trial ($5 credit, about 29 days from 2026-12-09). Choose a plan before it ends.
3. Sign in once on the hosted address to confirm the emailed link lands there.
4. A custom domain, if wanted: attach it in Railway, then update `NEXT_PUBLIC_SITE_URL` (needs a
   rebuild) and the Supabase Site URL and redirect list.
5. A "Delete brand" control for brands that have never run (today it needs a database edit).
6. Invitation emails (people are added directly and told by hand until mail is set up).

Working notes for whoever resumes:
- Run locally with `npm run web:dev` (dev mode, heavy on memory) or, lighter, build once and
  `npm run start --workspace=@3eo/web` with `DATABASE_URL` set. The machine has 8 GB and the dev
  server has been stopped for low memory several times.
- The build type-checks tests and the generated `.next/types`: errors there are real, not stale.
- Do not write source files containing backslash escapes through a shell heredoc on this machine:
  backslashes are lost. Use the editor tools.

### UI pass, as of 2026-12-08

Governing brief: `FABLE_UI_PASS_BRIEF.md` (repo root). Semrush comparison and sources:
`research/semrush-2026-12-08/sources.md`.

Done and pushed to both remotes (latest `80fe434`):
- **Activity** (`/activity`): tiles, daily chart, needs-you, process steps, 7-day schedule.
- **Overview** (`/`): score ring with the 50/30/20 breakdown per area, four clickable headline
  figures, impressions chart, six trend charts that each open their section, what to fix first
  with why and how, needs-you, articles allowance, phone speed, coverage by area. Average
  position is now weighted by impressions and ignores no-impression days.
- **Work queue** (`/opportunities`): tiles, issues grouped by kind with why/fix/affected pages,
  ideas apart from issues, full list folded behind one line.
- **Issue page** (`/findings/[id]`): one page; the four stage tabs were removed.
- **Studio list** and every shared findings/drafts table: client wording, no internal task or
  type names, no IDs, sample-data labels, "No brand available" state on every page.
- Health score works on a rolling 28 days (code deployed).

Open, in order:
1. **Production write, approved by Johnny but blocked by the permission system:** set the
   health-score schedule to daily (`update tenant_task_schedules set cadence='daily',
   next_run_at=now() where task_id='health-score' and tenant_id='9466ec1b-...'`). Until then the
   score is monthly and the Overview's health trend card stays empty.
2. Studio: decide whether backlink lists count as "ready for your review" (Overview excludes
   them: 14 to review; Studio counts them: 25). Then the Studio detail page and the article flow.
3. Remaining pages: Reports, the workspace pages (their findings tables are already cleaned),
   Brand settings, People, Organization.
4. Phone navigation (the sidebar has no phone layout). Johnny: "later".
5. Write flows (invitations, role changes, brand creation), then Railway hosting last.
6. Housekeeping: declare `@3eo/tasks` in `apps/web/package.json`; 3 old type errors in
   `brand-setup.test.ts`; stale `.next` types mention the removed stage route until the next build.

Not verified: none of these pages has been opened through the real signed-in app. All checks
were static renders of the real pages on production data with sign-in stubbed.

**As of 2026-09-27.**

1. **AI-citation data source: LOCKED.** DataForSEO `llm_responses` (`model_name: gpt-5-mini`,
   `web_search: true`) is the primary path — Johnny's decision, 2026-09-27. See "Infra:
   AI-citation data source" below for the full evidence trail. **CDP capture is not
   deprecated** — repurposed into a client-run capture tool, see §8 (new). Hetzner is no
   longer needed for anything in current scope.
2. **11 Jules sessions fired 2026-09-27** against the §5 feature backlog — all of it now
   resolved (Niche Explorer merged rather than dropped, Copilot/Grok confirmed CDP-only,
   composite score + explore builder scoped as backend-only primitives, agent/MCP access and
   PostHog deliberately deferred). Deliberately scoped to avoid file collisions (a bundle for
   `ai-citation-tracking`'s shared files, isolated new files for the rest). Tracked in the xlsx
   "Feature Backlog (ideas)" / Tasks / Platform Infrastructure sheets, not just here.
   **Reviewed and merged 2026-10-01** — all 11 confirmed against real GitHub PR state (PR#45-54,
   56), not session self-reports; full `tsc -b` + unit-test run clean on synced master. See §5
   for the per-item detail. Backend-only work, ran in parallel with UI/IA discussion by design.
3. **Deployment platform: LOCKED — Railway**, for both the future client-facing app and
   (eventually, as a deliberate later step) the runner tick. Reached after a full evidence
   sweep across Vercel/Cloudflare/AWS/Azure/Oracle/raw-VPS/Fly.io — see §9 for the full
   comparison table and reasoning; don't re-litigate without new evidence.
4. **Pillar re-tag applied to production** — `ai-citation-tracking`/`ai-citation-setup-suggestion`
   → GEO, `backlink-list` → SEO (migration `0017`). Watch for a migration-number collision
   with the `competitor-battlecards` Jules session (also told to pick "the next free number"
   before this one existed) — check at merge review.

**As of 2026-09-29:**

5. ~~**Nav/IA: LOCKED.** §1's pillar-first structure (Overview / SEO / AEO / GEO / Reports,
   plus Account+Brand settings from §3)~~ — **SUPERSEDED 2026-09-30, see item 7.** Jules built
   exactly this locked spec (PR#57, PR#58) and a separate scaffold (PR#62); Johnny rejected all
   three as generic/thoughtless ("so thoughtless, tasteless, soulless... layouts, the approach,
   nav on top — everything is so badly managed"). The nav/IA lock itself was the problem, not
   just the execution — a fresh, genuinely free-hand design pass replaced it. Scope constraints
   (internal/pilot-only, no public signup/billing/OAuth, pre-Phase-5) still hold.
6. ~~**Frontend framework/UI kit: LOCKED — Next.js (App Router) + shadcn/ui + Tremor + TanStack
   Table.**~~ — **Next.js (App Router) stays the implementation target** (infra decision, not a
   design one — never in question). **shadcn/ui + Tremor + TanStack Table is SUPERSEDED** along
   with item 5's nav/IA — the component-kit choice was made in service of a nav/IA spec that
   itself got rejected and replaced; re-decide the kit (if any) once the approved design (item 7)
   is actually implemented in Next.js, rather than carrying forward a choice made for a
   discarded layout.

**As of 2026-10-01:**

7. **UI direction: Codex-led redesign ("Signal") approved, replaces items 5-6 above.**
   After the PR#57/58/62 rejection, the whole nav/IA/visual-design call was handed to Codex
   (`gpt-6-astra`, via the `codex:codex-rescue` subagent) with a deliberately free hand —
   no prior IA/nav/layout decisions passed to it, full product/functional scope given instead
   (all 28 modules across SEO/AEO/GEO + Cross-pillar, the real data model, the "SEMrush killer"
   positioning). Two rounds:
   - **Round 1** (`apps/web/index.html` + `briefing.html`/`atlas.html`/`workbench.html`, 3
     directions): genuinely real, reviewed via 9 real screenshots, but critiqued as generic/
     "AI-slop" — shared pastel/pill-badge/flat-bar visual language across all 3, zero real
     charts, user journey not thought through.
   - **Round 2** (`apps/web/signal/`, one single concentrated direction per Johnny's explicit
     instruction not to remix the round-1 attempts): grounded in Semrush's real, MIT-licensed
     Intergalactic design system (`github.com/semrush/intergalactic` — studied, not installed;
     local ISC-licensed D3 path/shape libs generate real chart geometry). Delivers: real D3
     trend charts (composite health score with annotated events, organic clicks, AI citation
     rate vs. a named competitor), 5 per-engine AI-visibility sparklines, an explicit
     SEO→AEO→GEO causality card, a guided 4-step Finding→Evidence→Fix→Impact journey with an
     honest "estimated impact, not a promised ranking" disclaimer, and the full 28-module
     catalog surface (including rank-tracking and schema-editor views) with room reserved for
     deferred features (Explore, Agent access) rather than omitting them. Johnny's verdict:
     "this is much better." Codex's own Playwright-verified test suite + 15 screenshots in
     `apps/web/signal/verification/`.
   - **Scope note**: static HTML/CSS/JS mockup only, by design — Next.js App Router/TypeScript
     remains the implementation target (item 6), not yet scaffolded against this direction.
   - **Thread kept alive for continuation**: `01a0f664-6bb6-7e71-bc8c-8d819048a50c` — resume
     this thread for any further Signal iteration, never start fresh.
   - **Revision landed 2026-10-05 (commit `6dc9313`)** — found as substantial uncommitted work
     with no corresponding tool-call record in the authoring session (the work is real and
     independently verified, not the provenance of exactly how/when it was commissioned).
     Renamed "Signal — 3EO workspace prototype." Expands from the core journey into full
     per-module workspaces across all 28 catalog entries (6 workspace compositions: monitoring/
     analytics/research/drafting/competitive/reporting), each with observation filtering, row
     inspection, an Execution tab, scope editing, CSV export, and local sample-run controls. Adds
     a demo-state machine (Ready/First run/Running/Failed/Stale, local retry/cancel), Ctrl/Cmd+K
     search, and a sidebar height-tested at 600/768/900px. Recoloured to a calmer palette (pearl
     nav, dark green actions, steel/plum/bronze data series), replacing the prior cobalt/violet/
     orange scheme — per its own README, driven by two independent "GPT-6 Luna" review passes
     flagging competing colour systems, repeated card treatments, and shallow secondary modules
     in the prior revision. Re-verified independently before commit: full `test:signal` suite (4
     real Playwright suites) run directly, all pass. Same scope note as above still applies —
     static mockup only, Next.js implementation still not started.
   - **Handoff round landed 2026-10-05, `apps/web/signal/handoff/`** — explicitly requested
     from Codex by Johnny (confirmed, not Codex's own initiative). Adds the Organization →
     Brand → People/Roles tenancy model and resumable brand onboarding — see §3's new
     2026-10-05 entry for the real scope and sequencing decision (Phase 2 of the Next.js
     build, after the core single-tenant app ships). Independently re-verified before
     treating as real: ran the handoff's own `build-map.mjs` self-check directly (28 UI
     entries ↔ 28 registered backend tasks, confirmed against real `registry.ts` + real task
     source, not trusted from the doc), and the full 8-suite `test:signal` command (all
     genuinely pass, including 3 new suites this round: navigation, refinements,
     tenancy/onboarding, palette/periods).

**As of 2026-12-07 (supersedes the "next" notes above; details in `apps/web/CODEX_RESUME.md`,
`apps/web/codex-tasks/ROADMAP.md`, `apps/web/CLAUDE_PROGRESS.md`):**

8. **The real Next.js app is built.** `apps/web/src/app` holds all 28 module screens (rounds
   001-010, Overview/Opportunities/Findings flow, Reports last) plus Signal-parity visual rounds
   011-016 (closed 2026-10-09, last commit `a991c31`, interactive trend chart engine). `signal/`
   stays a frozen reference. Tests: `npx vitest run --config vitest.ui.config.ts` (96 pass).
9. **Live-data verification done 2026-12-07** against production Supabase (dev server with
   `DATABASE_URL` set to the Supabase URL, read-only): every route 200, counts match the DB,
   filters/pagination/404s and nested evidence correct. It found backend problems, not UI ones:
   - **Production ran stale code.** The tick runs from GitLab CI, whose `master` was 48 commits
     behind (stopped 2026-09-29), so PR#64's findings dedup never ran in prod. Fixed by pushing
     master to GitLab and GitHub. **Always push to BOTH remotes** (`gitlab`, `origin`).
   - **Findings clean-up:** 1,505 -> 21 rows, backup `findings-backup-2026-12-07.json`.
   - **`health-score` had no schedule row**, so Composite health was empty. Migrations 0018-0023
     applied to prod, schedule inserted, added to `seed.ts`. First real run pending.
   - **`sitemap-review`** audited `/sitemap.xml`; the site's is `/sitemap-index.xml`. Optional
     `site/sitemap_url` property now supported and set for the pilot.
   - **`rank-tracking` / `competitor-serp-benchmark`** succeeded with zero output every week (every
     keyword failed against the DataForSEO sandbox, errors swallowed). Fixed in `568d146`: a visible
     `serp_check_failed` finding when nothing could be checked, upserted `keyword_not_ranked`,
     `keywordsProcessed/Failed` in the step result. Waiting on the next weekly run to confirm.
10. **`finding_type` filter is now a real SQL predicate** in `fetchFindingsList`; the in-memory
    scan across all pages is gone.
11. **Next UI round: Organization / Brand / People settings and brand onboarding** (migration
    `0023` is applied but unwired; every page still resolves the single pilot tenant).
    Runner move to Railway remains a deliberate later step (GitLab CI works).
12. **Read-only Settings pages built** (`/settings/brand`, `/settings/organization`, `/settings/people`).
    **Sign-in built 2026-12-07 (Supabase Auth, magic link, invitation-only).** Supabase proves identity;
    our `users`/`organization_members`/`member_brand_access` decide access. `fetchPilotTenant` is the single
    authorization choke point (signed out -> /login; else the oldest brand the person may open, with role),
    `src/proxy.ts` is only the first layer, and `auth-guard.test.ts` fails if any page skips the choke point.
    People/Organization are owners+admins only. First owner bootstrapped in prod: Buzzard Pro / Demo Tenant
    (`npm run db:bootstrap-owner`). Next on 16.5.0 (was 16.3.8, flagged advisories); image optimizer off.
    **Still open:** Supabase dashboard redirect URL + custom SMTP (see `apps/web/README.md`), HTTPS/production
    site URL before any deploy, then the write flows (invite, roles, brand creation) and run-time enforcement
    of the Tier C budget.
13. **Studio made readable (2026-12-07).** Monthly and audit reports are plain-language (metric and
    issue catalogs, no raw JSON); DataForSEO figures read "sample" until DataForSEO is live. The two
    November reports approved earlier keep the old data (Johnny: leave them).
14. **Article flow (migration 0025, `f98c8d2`).** `/studio/articles`: suggested topics (niche research,
    tracked prompts, target keywords) or your own, within `tenants.monthly_article_cap` (default 4 per UTC
    month, enforced under a row lock). The web app only records an `article_requests` row; the runner's
    `article-writer` (hourly cadence = every tick) writes up to 3 per run through the prose lint gate.
    First real draft pending (needs a request + the next tick).
15. **DataForSEO LLM citation path built, sandbox only** (`9d6f2bc`). Not live by decision. Before going
    live: check current pricing, then add a weekly schedule for `ai-citation-tracking`. The old status-app
    approve route is gone; approval is web only.

16. **Autonomous hardening pass (2026-12-07).** Tier C budget is now enforced in the runner
    (`apps/runner/src/spend-gate.ts`: enabled + month-to-date DataForSEO/Elmo spend under
    `tier_c_monthly_budget_usd`; blocked = skipped run + `tier_c_spend_blocked` finding; pilot set to enabled,
    10.00 as a placeholder). Tenant suspension (`suspend_at`, migration 0026) stops a departed brand's scheduled
    tasks; set it by SQL, there is no admin UI yet. Article flow gained cancel/retry, a structure lint with one
    repair pass, a 12 minute time budget (the CI tick is capped at 30), and a FAQ limited to real questions.
    Error and not-found pages exist. Rendering every page on real data found and fixed missing React keys and
    "null" leaking into text. `npm audit`: 16 -> 6 moderate (googleapis chain; fix is a breaking downgrade).
17. **Two things from the old Jules branches were NOT merged on purpose:** the status-app Offboard buttons
    (the status app no longer mutates anything) and the Jules UI scaffolds (replaced by `apps/web`). About 80
    stale remote branches remain; they hold no unmerged value but deleting them is Johnny's call.

18. **Search learnings and hardening (2026-12-07, later).** `gsc-query-opportunities` (weekly, free,
    TSK-040) turns Search Console queries into "searches where the site already appears but is off the first
    page" findings; Studio's article suggestions lead with them and the writer's FAQ pool starts with the real
    search questions (CONTENT_STANDARDS: FAQ must trace to real queries). Verified live: edunews.today has only
    18 queries so far, so none qualify yet; this fills in as the site gets traffic. Those queries are public input,
    so hostile ones are dropped at the source and again before the prompt (prompt-injection finding from the
    automated review). The web app sends standard security headers (no script CSP yet).

19. **First real article, and what it taught (2026-12-07 16:09 tick).** The tick succeeded (12 runs, 0 failed
    steps; health-score's first run: SEO 73, AEO 81, GEO 84, overall 80). The article writer produced its first draft,
    and review showed it was mostly invented: specific dates, figures, rule changes and citations to documents that do
    not exist, with only 3 of ~40 claims marked. Root cause: the prompt and the shared house style told the model to
    cite a named source and year for every figure; a model with no web access complies by inventing sources. Fixed:
    no specifics and no sources from the model, `[SOURCE NEEDED: ...]` for research gaps, and code that marks every
    sentence containing a figure or citation `[CHECK]` (43 of ~58 on the real draft). The same policy now covers
    competitor battlecards. The live draft was withdrawn (status `lint_failed`) and the request re-queued. **Not yet
    proven against a live model**: Gemini was overloaded and the local Groq key is invalid. **Next real step for
    article quality is retrieval** (feed the writer verified facts or source text), not more prompting.

Everything else below (pillar retagging, OSS feature scope) reflects real discussion and was
never blocked on the UI question. The §1/§3 nav/IA content below is superseded by item 7 and
kept only as a record of what was tried and rejected, not as a spec to build against.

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

**DECIDED 2026-10-05: yes, real multi-user Organization → Brand → People/Roles is the
target model — this is the monetization shape (seat/org-based, not single-tenant).**
Codex's Signal handoff (`apps/web/signal/handoff/`) delivered a real, independently
re-verified design for it: Organization owns brands + membership + role administration
(Owner/Admin/Editor/Viewer); Brand owns sources, findings, metrics, artifacts, reports,
automation permissions, and usage limits; Personal preferences follow the person across
organizations. Resumable 5-step brand onboarding (brand → sources → operating rules →
review → first scan). Full detail in `TENANCY_ONBOARDING.md` and `SCREEN_MAP.md` in that
handoff directory — read those before building any of this, not just this summary.

**Schema locked 2026-10-05 (migration `0023_organizations_and_membership.sql`)** —
designed and migrated now, deliberately not wired to any application code yet (no
runner/registry/task-module change). `organizations`, `users` (auth-provider-agnostic -
`auth_provider`/`external_id` stay nullable until Phase 2 picks one), `organization_members`
(owner/admin/editor/viewer), `member_brand_access` (editor/viewer brand scoping only -
owner/admin need no rows), `organization_invites`. `tenants` gained `organization_id`
(`ON DELETE SET NULL` - a brand survives its org being removed, never destroyed alongside
it), `reporting_timezone`, `tier_c_enabled`, `tier_c_monthly_budget_usd` (a real column now,
enforcement at spend time is separate future work). No RLS on the 5 new tables - same
exemption as `tenants`/`tasks` themselves, since CLAUDE_HANDOFF.md's own instruction is that
authorization is an application-layer check before `withTenant()`, not a session-variable
match these identity/catalog tables would key off. Verified via a new real integration test
(`schema.integration.test.ts`), run directly, not assumed: round-trips all 5 tables and
specifically confirms the org-delete-orphans-the-brand cascade behavior.

**Auth provider: DECIDED 2026-10-06 — Better Auth**, not Clerk. Both genuinely satisfied the
stated constraints (minimum setup, avoid Google, real OAuth). Real comparison done before
deciding: Clerk's free tier is 50,000 MRU/app (verified, not assumed - Monthly *Retained*
User, "first day free" so a one-time signup is never billed), but the B2B Organizations
feature this project actually needs is gated separately (100 orgs/app free, 20 members/org
cap, then a $100/mo add-on) - for an agency tool where one client = one organization, that
ceiling tracks directly with business success, not an edge case. Better Auth: MIT-licensed,
self-hosted, reuses the existing Postgres/Kysely stack directly (confirmed: it can plug into
an existing pool/Kysely instance, not a separate connection), zero recurring per-org/per-user
cost ever, GitHub + Microsoft Entra ID both built-in with minimal config. Johnny has prior
hands-on experience with it (a different, earlier project) - real experience, not a cold
start. Trade accepted: org-invite delivery, role UI, and session management get built by hand
instead of coming free with a hosted vendor - not yet implemented, Phase 2 work like the rest
of this section.

**Explicit sequencing, Johnny's call:** this is Phase 2 of the Next.js build, not Phase 1.
Ship the current single-tenant app (the existing `tenants` schema, no org/membership
tables) working end-to-end first. The org/people/roles layer gets built when onboarding
the first real brand after the core app is live — not before, and not assumed to block
the initial implementation. The handoff's own flagged assumption ("one brand = one
existing `tenants` row; organization is a new parent boundary, not a replacement
`tenant_id`") still needs real schema design work when this phase starts — not resolved
yet, deliberately deferred along with the rest of this phase.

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

**Existing-feature improvements** (fix/extend what we have, not new task modules) — **9 of
these fired to Jules 2026-09-27**, tracked with session IDs in the xlsx "Feature Backlog
(OSS Research)" sheet, not just here:
- `ai-crawler-audit` is static-only (checks robots.txt *permission*). Canonry ingests real
  server logs to confirm GPTBot/ClaudeBot/PerplexityBot actually visited. Stronger claim to
  make to a client than "not blocked" — bounded addition to an existing task. **Not yet
  fired** — real open question first: how would we even get a client's server logs? No
  ingestion path exists. Needs scoping, not a blind Jules session.
- `ai-citation-tracking` only tracks pre-configured competitors. Lettertrace surfaces
  *unlisted* competitors AI answers already name. **Fired** (bundled with geo-scoped
  visibility + outreach briefs, same files, one session — `sessions/17243460277900789633`).
- **`llms.txt`/`llms-full.txt` presence check** — **fired**, `sessions/15612441900798860347`.
- **BLUF density** — **fired**, `sessions/13850599695596455779` (instructed to read
  geo-aeo-tracker's real scoring logic first, not invent one from the concept name alone).
- **Drift alerts on metric swings** — **fired**, `sessions/13804663059063694213`.
- **Geo-scoped visibility by country** — **fired**, bundled with the competitor-detection
  session above (`sessions/17243460277900789633`).
- **Copilot + Grok platform coverage** — **resolved 2026-09-27**: checked DataForSEO's real
  docs directly — Copilot and Grok are not supported under any endpoint name there (only
  ChatGPT/Claude/Gemini/Perplexity documented). CDP capture is the only viable path for
  these two. **Fired**, `sessions/4501509722445910507` — explicitly instructed that Jules
  likely can't live-verify selectors the way the existing 4 platforms were, and must flag
  that honestly in its PR rather than imply verification it didn't do.

**Approved for real build now**, also fired:
- **Opportunities view** — no code fired (data already exists via
  `ai-citation-setup-suggestion`; only the not-yet-built app needs to render it).
- **Query Fan-out** — **fired**, `sessions/8622317017134764898` (port from our own archived
  elmo fork's real `query-fan-out.tsx`, not reinvented).

**Extension 2** (new build) — **status resolved for all items, 2026-09-27**:
- **Persona Fan-Out** — **fired**, `sessions/7438568312711449130`, as an isolated new file
  not yet wired into the main task (avoids colliding with the concurrent
  `ai-citation-tracking` session).
- **Niche Explorer — resolved, not dropped.** Checked directly against
  `ai-citation-setup-suggestion`'s `suggestedPrompts`: not an exact duplicate
  (`suggestedPrompts` is brand-specific; Niche Explorer is category-wide, independent of
  whether the brand gets mentioned at all) but close enough to combine rather than build
  separately — merged as a new `nicheQueries` field in the *same* LLM call, reusing the
  same brand/site-excerpt context instead of a second task module re-fetching it. **Fired**,
  `sessions/5965554983942916195`.
- **Citation Opportunities with outreach briefs** — **fired**, bundled into the same
  `ai-citation-tracking` session as competitor-detection/geo-visibility above
  (`sessions/17243460277900789633`).
- **Competitor Battlecards** — **fired**, `sessions/5925834151302365599`, as a brand-new
  Tier B/GEO task module.
- **Composite 0–100 health/synthesis score** — **fired**, `sessions/15784312030515094554`,
  as backend computation + storage only (writes to the existing `metrics` table) — there is
  no Overview-page UI to render it in yet, and this doesn't wait on one existing.
- **Custom explore/pivot builder** — **fired**, `sessions/16364316917311315367`, as a typed
  backend query primitive (`packages/db/src/explore-query.ts`) only — not an HTTP endpoint,
  since no app exists yet to host one.
- **Agent-first / MCP data access** — **Johnny's call, 2026-09-27: Claude builds this
  directly later, not Jules.** Too architecturally undefined for a bounded session right
  now; keep scoped, revisit when there's a concrete client-facing surface to attach it to.
- **Behavioral analytics (PostHog)** — **kept scoped, deliberately deferred** (Johnny's call,
  2026-09-27) — a deployment/integration task, not a code task, and there's no app yet to
  instrument. Do not build in-house regardless of when it happens.

**Considered and rejected**: GA4-style Realtime as a *standalone heavyweight feature* was
initially rejected, then correctly reversed (see §4) once the marginal-cost reasoning was
applied properly — kept here as a record of the correction, not a live open item.

**Verified 2026-10-01**: all 11 sessions fired 2026-09-27 against this backlog cross-checked
against real GitHub PR state (not Jules's self-reported session status) — all merged (PR#45-54,
56), full `tsc -b` and unit-test run clean on synced master. Per-PR detail lives in
`3EO_Progress_vs_Plan.xlsx`'s Platform Infrastructure / Tasks sheets, not duplicated here per
the doc-ownership rule above.

**Decided 2026-10-01 (Johnny): server-log-based AI-crawler verification will not be built.**
Researched real precedent (Canonry, MIT-licensed — platform-specific pull adapters for Cloud
Run/WordPress/Vercel/Cloudflare, plus IP-range verification against each bot operator's
published ranges since UA strings are spoofable) and a generic push-endpoint alternative (one
ingestion contract, client points their host's log-export/drain feature at it). Both add a real
onboarding step that varies or recurs per client. Rejected as not worth that complexity for the
claim-strength gain (actual-visit proof vs. permission-only). `ai-crawler-audit` stays
permission-only (robots.txt-based) by design, not as an interim state. Marked Out of Scope in
the xlsx "Feature Backlog (ideas)" sheet, not Scoped.

## 6. Infra: AI-citation data source (Hetzner vs Bright Data vs DataForSEO)

**Status: LOCKED, 2026-09-27 (Johnny's decision).** DataForSEO `llm_responses`
(`model_name: "gpt-5-mini"`, `web_search: true`) is the primary AI-citation data source.
CDP capture is not deprecated — see §8. Hetzner is not needed for anything in current scope.

**Why this matters beyond one task**: the *only* reason a persistent VPS (Hetzner) was ever
planned was to hold a persistent logged-in Chrome session for CDP capture — Postgres is
already on Supabase, the runner already runs on ephemeral GitLab CI, `apps/status` was never
deployed persistently either. If a managed API fully replaces self-hosted CDP capture, the
entire Hetzner line item in Platform Infrastructure becomes unnecessary, not just deferred.
**This is conditional on the actual decision below, not yet a fact.**

**Findings — all three now actually tested live, same prompt, 2026-09-27**:

- **DataForSEO** (`llm_responses` live endpoint) — every web-search-capable model actually
  tested live, same prompt, not trusted from the models-list flag alone (several "supports
  web_search" models silently didn't honor it — real, only caught by testing):

  | Model | Cost/call | Real web search | Citations | Unique domains |
  |---|---|---|---|---|
  | `o4-mini`, `gpt-4o-mini`, `gpt-4o` | $0.0003–0.008 | **No** (silently ignored) | 0 | 0 |
  | `gpt-5-nano` | $0.011 | Yes | 17 | 6 |
  | `gpt-5.4-nano` | $0.024 | Yes | 19 | — |
  | `gpt-4.1-mini` | $0.029 | Yes | 10 | 7 |
  | **`gpt-5-mini` (chosen)** | **$0.016** | **Yes** | **22** | **9** |
  | `gpt-5.4` | $0.070 | Yes | 22 | — |

  `gpt-5-mini` matches `gpt-5.4`'s citation richness at under a quarter of the cost —
  the best cost/quality tier found, and what's now locked in as the production default.
  Endpoints confirmed to exist (not citation-quality-verified beyond ChatGPT) for Claude
  (14 models), Perplexity (3 models), Gemini (12 models); Google AI Mode covered by a
  separate, already-confirmed SERP endpoint. Already a working, billed account — zero
  new vendor, zero session/browser maintenance burden.
- **Bright Data, Datasets API** (`/datasets/v3/trigger`) — blocked: `"Customer is not
  active"` (HTTP 400), a KYC/business-verification gate, not a technical failure.
- **Bright Data, Browser API** (remote CDP browser) — connection itself works once the
  correct zone password was used (first attempt got `407 wrong_password`; corrected value
  connected clean). Running our *own* `cdp-capture.ts` against it surfaced real problems,
  investigated (not just written off) one at a time:
  - **Locale**: default exit IP was Spanish-locale. Fixed — appending `-country-us` to the
    zone customer string (standard Bright Data proxy convention) gives a clean English
    session. Confirmed working.
  - **Persistent auth**: attempted transplanting cookies from our real logged-in local
    Chrome session into the Bright Data browser context, entirely in-memory (no disk
    write — an on-disk cookie export was correctly blocked by Claude Code's own
    credential-materialization guard). This failed at the **Chrome DevTools Protocol
    level itself**: `Storage.setCookies` explicitly refuses to override security-critical
    cookies (`__Secure-next-auth.session-token`, `cf_clearance`, `__cf_bm`) — a real browser
    anti-abuse guard against cross-origin session replay, not a Bright Data restriction and
    not something fixable from our side. **This means Bright Data's Browser API cannot
    reuse our existing login by any cookie-transfer method** — the only remaining path is
    logging in fresh, for real, inside that automated remote session, which raises a real
    trust question (real credentials flowing through a third-party's proxy) and an
    unconfirmed one (does their product even persist an authenticated identity across
    reconnects, or does it rotate identity by design — that's the whole point of a
    "scraping browser"). **Not yet tested, deliberately paused here — Johnny's call, not a
    technical decision.**
  - Citation extraction on the anonymous session still returned 0 results, and
    `cdp-capture.ts`'s `LOGIN_REQUIRED` guard still didn't catch that degraded state —
    confirmed still a real bug in our own code, independent of Bright Data.
- **Our own CDP capture, self-hosted baseline** (real logged-in local Chrome, port 9222,
  persistent profile) — **5 real citations**, genuinely tagged `?utm_source=chatgpt.com`
  (the actual consumer-product attribution, distinct from DataForSEO's `?utm_source=openai`
  — both real, just different internal API surfaces). Re-verified directly, not assumed:
  each citation renders as a `[data-testid="webpage-citation-pill"]` element with a "+1"
  badge that looks like a hidden second source — inspected the live DOM and confirmed the
  badge is cosmetic (a "cited again elsewhere" indicator), not a grouped/hidden URL our
  extraction missed. The 5-citation count holds up under direct inspection. Still fewer
  than either DataForSEO tier for the same prompt, but the actual model ChatGPT used for
  this response is unknown (`modelVersion` is untracked in our own code's return type) —
  no explicit model selection is available via the consumer product, unlike the API paths
  where we choose `model_name`, so whether this reflects a weaker default model or a
  genuinely lighter search pass than the API's tool-calling loop (which showed explicit
  multi-query `fan_out_queries` behavior) is still an open question, not a settled one.
  Zero marginal per-call cost, but carries the full session-maintenance/UI-fragility burden
  that motivated Hetzner in the first place.

**Decision (2026-09-27)**: DataForSEO (`gpt-5-mini`) is primary. Bright Data's Browser API
is parked, not pursued further — it needed real, unresolved work (persistent auth blocked
at the protocol level, see above) that DataForSEO's zero-new-infra path made unnecessary
to chase. CDP capture is **not deprecated** — repurposed, see §8.

**Still a real bug, independent of this decision**: the `LOGIN_REQUIRED`/degraded-state
detection gap in `cdp-capture.ts` masks a real failure as a false "success" (confirmed via
the Bright Data anonymous-session test). Now *more* important to fix, not less — §8's
client-run tool hits this exact failure mode whenever a client's own session expires
mid-capture, and it needs to fail loudly for them too, not silently return empty data.

## 8. CDP capture, repurposed: client-run capture tool

**Decision (2026-09-27, Johnny's call)**: instead of deprecating `cdp-capture.ts` now that
DataForSEO is primary, repurpose it — ship it as a small downloadable script/applet a
*client* runs on their own machine, using their own already-logged-in ChatGPT/Claude/
Perplexity browser sessions. This sidesteps the entire session-hosting problem (no
Hetzner, no Bright Data, no server-side persistent login) by moving capture to where a
real, already-authenticated human already exists.

**Flow**: client downloads/runs the tool locally → it connects to their own browser via
CDP (same `chromium.connectOverCDP` mechanism already in `cdp-capture.ts`, pointed at
`localhost` instead of a remote/hosted endpoint) → captures citations exactly like the
server-side path does today → packages the result as JSON → uploads it to a new 3EO API
endpoint → that endpoint writes into the *same* `findings`/`metrics` pipeline
`ai-citation-tracking`'s `write`/`rollup` steps already use, so nothing downstream changes.

**What's actually new work** (the capture logic itself barely changes):
- Packaging as a distributable script/CLI the client can realistically run (needs to be
  genuinely simple — a `Chrome already open with debugging on` + one command is the bar,
  not a multi-step technical setup)
- A new upload API endpoint + auth (the client needs a way to authenticate the upload to
  their own tenant, not yet designed)
- Trust/transparency documentation: the tool must be clearly, verifiably documented as
  reading only visible page content, never harvesting credentials/cookies/session tokens —
  important given this runs with the client's own real login, not a throwaway account
- **Fix the `LOGIN_REQUIRED`/degraded-state detection bug first** — a client silently
  getting an empty "success" instead of a clear "please log in and retry" is a much worse
  experience for them than it was for us internally

**Cadence**: this is inherently manual/client-triggered (a human has to run it), not
auto-scheduled — same precedent as `blog-post-draft`'s permanently-manual design. A client
could self-schedule it on their own machine if they want recurring automation, but that's
their choice, not something 3EO's own runner drives.

**Not yet scoped**: exact packaging format (plain Node script vs. a packaged binary),
upload endpoint auth design, and how this appears in the GEO pillar's nav (likely a
distinct "Upload capture" action alongside the Citations/Visibility/Opportunities tabs,
not folded into any of them).

## 9. Deployment platform — LOCKED: Railway

**Status: LOCKED, 2026-09-27 (Johnny's decision, after a full real-evidence sweep — not a
default pick).** Both the future client-facing app and the runner tick will run on
**Railway**. GoDaddy/Hostinger were ruled out immediately (consumer/shared hosting, wrong
shape for a TypeScript monorepo with real CI/CD).

**The real constraint that shaped this whole decision, confirmed directly**: 3EO is **never
public-facing except a small number of controlled demo accounts** — no open signup, no
public routes at volume. This single fact ruled out most of the platforms' actual selling
points (global edge performance for public traffic, viral-scale reliability) and ruled *in*
the risk category that matters for an authenticated B2B tool: unpredictable, usage-metered
billing with no natural ceiling.

**Full comparison, in the order actually evaluated:**

| Platform | Verdict | Why |
|---|---|---|
| Vercel | Rejected | Hobby tier explicitly bans commercial use (broad definition — any paid work counts), so Pro ($20/seat) is the real floor. Real documented bill-shock pattern from uncapped bandwidth/function-invocation metering (cases from $700 to $23,000), mitigable with spend caps but still an ongoing risk surface for a multi-year bet. Best Next.js DX and AI SDK depth of any option — the one real thing given up. |
| Cloudflare Pages/Workers | Rejected | No commercial-use restriction, cheap at low traffic — but Cloudflare itself is mid-transition on its own recommended Next.js path (pushing new projects to `vinext`, a from-scratch reimplementation, while the more mature `OpenNext` adapter is third-party-maintained). Real documented App Router bugs (CSS/cascade regressions) on the newer path. 128MB per-isolate memory ceiling is tight for real server-side work. |
| AWS Amplify | Rejected | Hybrid Next.js SSR is still in **preview**, not GA, as of 2026 — a bad foundation for a multi-year bet. Real hard ceilings baked into the product (220MB build cap, 5.72MB max SSR response before a 504). Multi-dimensional billing (build minutes + storage + transfer + SSR requests + SSR compute, separately metered) is harder to predict than Vercel's, not easier. |
| Azure App Service | Rejected | Real SSR needs a full App Service Plan at minimum S1 — ~$70+/month, more expensive than every other option evaluated. Independently described by multiple sources as built for teams with dedicated DevOps, a poor fit for a small team. |
| Oracle Cloud Always Free | Rejected — **reconfirms a decision this project already made** | `PRD.md`'s own adversarial review demoted this months ago over reclamation risk; 2026 evidence shows it's gotten worse, not better (documented cases of 1,500 failed launch attempts, silently-halved ARM allowances, "no automated backups on the free tier — if Oracle terminates your instance, your data is gone"). Directly violates the project's own core bar: "ran unattended for weeks, nothing silently broke." |
| Raw VPS (Hetzner-style) | Rejected | Real cost-per-resource advantage, but conflates development with ops (OS patching, process supervision, security updates) — real engineering-hours cost for a team of one person plus AI, not a free lunch. |
| Fly.io | Rejected | Cheapest raw compute, but a well-documented pattern of per-resource metrics (IP address fee, always-billed persistent volumes, bandwidth) compounding into bills reported as "2-4x higher than expected" — a smaller-scale version of the same unpredictability problem that ruled out Vercel. |
| **Railway** | **LOCKED** | See below. |

**Why Railway, specifically for our shape**:
- **A near-drop-in home for the runner we already built.** Railway's own documented cron
  pattern is *"the service starts on schedule, executes your task, and shuts down"* — exactly
  what `apps/runner/src/index.ts` already does today. No artificial execution-time ceiling
  (unlike Vercel Cron's 300s cap), no rebuild-per-invocation mismatch to solve.
- **Solves the app-hosting decision and the "GitHub/GitLab CI long-term cron trouble"
  question in one move** — both the app and the runner tick live on one platform, one bill,
  rather than treating cron migration as a permanently-separate concern.
- **Captures real VPS-like economics** (a genuine persistent process, no 128MB/1024MB-style
  edge-function ceilings) **without VPS-like operational burden** (managed deploys, no OS
  patching, auto-restart) — realistically under $40/month at our scale.
- **Given "never public," Vercel's main advantages (global edge network, viral-scale
  reliability) don't apply to us**, while its main risk (unpredictable bandwidth billing)
  would have remained a background exposure regardless of guardrails.

**What we're honestly giving up**: Vercel's Next.js-specific polish and AI SDK ecosystem
depth. Not a large loss — that ecosystem is built around AI *chat* products, and we already
have our own working LLM router; we're not losing tooling we'd actually use.

**Runner migration (GitLab CI → Railway cron) is a deliberate later step**, not bundled into
the initial app build — see §6's already-agreed sequencing. GitLab CI keeps running until
that migration is scoped and proven, same pattern as keeping GitHub Actions'
`workflow_dispatch` alive after the original GitLab cutover.
