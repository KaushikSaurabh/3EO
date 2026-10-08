# 3EO web build roadmap

The full 28-screen catalog from `apps/web/signal/handoff/SCREEN_MAP.md` /
`MODULE_MAP.md`, sequenced into rounds. Each round is a numbered task doc in
this folder. Codex still does **one round at a time** and stops after each
(`REFERENCE.md`'s standing rule) — this file exists so the whole build is
visible up front instead of being decided round by round.

Finding_type / metric_key / artifact `kind` values below were read directly
from each task's real source in `packages/tasks/src/<task>/index.ts`, not
guessed. A task doc's own "Confirmed data contract" section is only filled
in with an exact exported function signature once I've actually built and
independently verified that round's `*-data.ts` file — for rounds other
than the next one up, that happens right before the round is authorized,
same as every round so far.

## Status

| Round | Doc | Workspace / modules | Shape | Status |
| --- | --- | --- | --- | --- |
| — | — | Overview | custom | **Done** (committed `77ea829`) |
| — | — | Work queue: Opportunities + Finding detail/evidence/fix/impact (generic across every finding-producing task) | findings | **Done** (committed `f6832a3`) |
| 001 | `001-analytics.md` | Search analytics (gsc-health), GA4 analytics, Composite health (health-score) | metrics | **Done**, verified |
| 002 | `002-studio.md` | Content studio core: generic Artifacts review flow + Blog post drafts | **new shape: artifacts** | **Done**, verified |
| 003 | `003-technical.md` | Technical SEO: GSC technical health, Sitemap monitoring, Core Web Vitals (psi-cwv + page-speed-recommendations) | findings + metrics + artifacts | **Done**, verified |
| 004 | `004-content.md` | Content & structure remainder: On-page content health, Internal link audit + remediation | findings + artifacts | **Done**, verified |
| 005 | `005-answers-audits.md` | AEO audits: AI crawler access, Schema validation, AI discovery files, Image alt-text audit, AI citation setup | findings | **Done**, verified |
| 006 | `006-answers-drafts.md` | AEO drafts: Schema generation, Alt-text generation, Direct-answer optimization | artifacts | **Done**, verified |
| 007 | `007-backlinks.md` | Backlinks: Backlink audit, Backlink list | metrics + artifacts | **Done**, verified |
| 008 | `008-search.md` | Search intelligence remainder: Keyword research, Rank tracking, Competitor SERP benchmark | findings + metrics | **Done**, verified |
| 009 | `009-geo.md` | GEO · AI visibility: AI citation tracking (+ Competitor discovery, a derived view — see note below), Competitor battlecards | findings + artifacts | **Done**, verified |
| 010 | `010-reports.md` | Reports: Monthly report, Audit report | artifacts | **Done**, verified |
| 011 | `011-visual-polish.md` | Foundation: Sidebar active-state (real functional gap, not just visual), shared panel/card/button/typography/empty-state/chart chrome in `globals.css` — prerequisite for 012-016, no layout restructuring itself | **shared chrome, cross-cutting** | **Done**, verified live with Playwright screenshots (`b570096`) |
| 012 | `012-shape-monitor.md` | "Monitor" shape (content + 320px history rail): GSC health, sitemap, internal-link audit, AI crawler access, schema validation, AI discovery files, image alt-text audit, AI citation setup. Rail is a real severity breakdown (new `fetchFindingsSeverityBreakdown`), not a fabricated trend, for the many tasks with no correlated metric | **layout, 8 pages** | **Done**, verified live |
| 013 | (implemented directly, no doc) | "Analytics" shape (single column, metric-inline treatment): Search analytics, GA4 analytics, Composite health, **Core Web Vitals** (moved here from 012 - it's pure metrics, no findings table, doesn't fit monitor's data+rail split). CWV's desktop/mobile 2-column comparison kept deliberately - genuinely useful, Signal's fixture has no equivalent to defer to | **layout, 4 pages** | **Done**, verified live against Signal reference (`0c80531`) |
| 014 | (implemented directly, no doc) | "Research/competitive" shape (260px stat column beside a narrower chart, adapted from signal/studio.css's `.research .history-sheet`): Backlinks (reuses `SearchMetricSeries`), keyword research/rank tracking/competitor benchmark (free - already used `SearchMetricSeries` since round 008). **AI citation tracking** moved to round 012's monitor shape instead (findings-only, no metric - reuses `MonitorRail`); **competitor battlecards** moved to round 015 (artifact-only, fits drafting shape better) | **layout, 4 pages** | **Done**, verified live (`4bc0291`..`46d38d6`) |
| 015 | (implemented directly, no doc) | "Drafting/report" shape (280px assignment/report-sheet aside + stacked main, adapted from `.assignment-sheet`/`.report-sheet`): Studio list+detail (zero prior test coverage, closed with a new test file), AEO drafts x3, On-page content health, Reports (2 kinds merged into one combined rail), **Competitor battlecards** (moved from 014). New `fetchArtifactsStatusBreakdown` data-layer function, real (not fabricated) status breakdown per page | **layout, ~8 pages/flows** | **Done**, verified live (`2bf533d`) |
| 016 | (implemented directly, no doc) | Overview's bespoke `health-stage`/`work-grid` composition (not one of the 6 module families): 3-column health-stage (composite score/history/pillar breakdown, adapted from `signal/workspace.js`'s `overview()`) + 2-column work-grid (findings-by-severity, latest run). New `pillarScores` on `fetchOverviewData` (health_score_seo/_aeo/_geo). Deliberately drops Signal's fabricated "priority investigation"/"visibility in the wild"/"action plan" sections - no real data backs them | **layout, 1 page** | **Done**, verified live against Signal reference (`abfec1a`) |

Real bug found and fixed during round 014, cross-cutting (not scoped to
one round): the sidebar/topbar's active-state matching only compared
pathname, not query string. Two sub-items sharing a pathname but
differing only by query (citation-tracking vs. its own derived-view
preset) both showed active simultaneously, and the topbar breadcrumb
never reflected the query-selected view. Fixed with a shared
`isSubItemActive` (`workspace-nav.ts`) - exact query match for
query-qualified items, deferring bare items to any matching sibling.
No-op for every other group (none of their sub-items carry a query).

Rounds 013-016 have no task docs - they're implemented directly (see the
"Would it be better if you attended it?" decision), not relayed to
Codex, so there's no handoff doc to write for them.

Both moves above are deliberate deviations from Signal's own fixture
grouping (which lists CWV and on-page-content-health under "monitor"
regardless of real backend data shape) - made because our real backend
splits cleanly into findings/metrics/artifacts and the UI shape should
follow what a page actually renders, not the fixture's category label.
`ai-citation-setup-suggestion` was kept in round 012 despite Signal
listing it under "drafting" - it shares `AnswersAuditPage`/findings with
its four sibling AEO audits, so treating it differently would be
inconsistent for no real reason, not Signal-fidelity.

All 10 catalog rounds complete as of 2026-10-07 and committed (`9b9a4ef`).
Rounds 011-016 are a real structural-parity initiative against the
approved Signal design (full layout parity, chosen explicitly over a
chrome-only pass after an honest assessment of the gap — see round 011's
doc for the "why this exists" writeup and the real per-family layout
patterns read directly from `signal/workspace.js` and
`signal/module-views.js`, not CSS alone). Round 011 is a hard prerequisite
for 012-016 (the shared panel/typography/button system every shape
composition is built on).

**Rounds 011-016 are now all complete as of 2026-10-08** — every one of the
28 catalog screens plus Overview now matches its real Signal-family layout
shape, verified live against both the real dev server and the Signal
reference server at every round. The only data-layer additions across
011-016 are small, genuine aggregates each shape actually needed
(`fetchFindingsSeverityBreakdown`, `fetchArtifactsStatusBreakdown`,
`pillarScores` on `fetchOverviewData`) — this was presentation-structure
work on top of already-verified data, not a data-layer rebuild.

One known mismatch to resolve during 012/015, not now: Signal groups
`ai-citation-setup-suggestion` under its "drafting" family even though it
writes to `findings` (built as a findings page in round 005/006 by data
shape). Note it, don't silently force it into one shape without a reason.

## Real data-layer fixes made along the way (not in the original plan)

Each one was found by checking real production data before dispatching
the round that needed it, not discovered later as a bug:

- **Round 003**: `psi-cwv` is genuinely multi-dimensional (desktop/mobile
  lab runs under one metric_key) — added `fetchMetricDimensions` and an
  optional `dimensionsHash` param on `fetchMetricSeries`.
- **Round 005**: `fetchFindingsList` ordered only by `last_seen_at`, no
  tiebreaker — reproduced real duplicate/skipped rows paginating 390 tied
  timestamps, fixed with a secondary `id DESC` sort.
- **Round 007**: `backlinks_summary` bundles extra real fields (`rank`,
  `referringDomains`, `backlinksSpamScore`) into `dimensions` that plain
  `fetchMetricSeries` would drop — added `fetchMetricSeriesWithDimensions`.
- **Round 008**: `keyword_search_volume` is both multi-series (per
  keyword) and dimension-rich (cpc/competition per keyword) at once —
  extended `fetchMetricSeriesWithDimensions` with the same optional
  `dimensionsHash` param `fetchMetricSeries` already had.

## What's next (not started, not authorized)

Per round 010's closing note: **Organization/Brand/People settings and
brand onboarding** is the strongest candidate for an 11th round — every
real page so far still resolves the single pilot tenant via
`fetchPilotTenant`, while the schema for real multi-tenant org/brand
ownership already exists (migration `0023_organizations_and_membership.sql`)
and is explicitly unwired to the UI on purpose until the core app is
solid. Two narrower follow-ups were also flagged, not full rounds:
source-task attribution if `serp_rank_position` gets real shared data
(008), and a server-side `finding_type` filter in `findings-data.ts` if
GEO's derived views (009) outgrow a pilot-scale in-memory scan.

That's all 28 `SCREEN_MAP.md` entries (3 done pre-roadmap, 1 done as round
001, 24 remaining across rounds 002–010; **Competitor discovery** is a
derived view of `ai-citation-tracking` findings
(`ai_citation_discovered_competitor`), not a separate backend task — folded
into round 009, not its own round).

## Why this order

1. **002 before everything else because it's a dependency.** Ten of the
   remaining 24 modules (`page-speed-recommendations`,
   `internal-linking-remediation`, `schema-generation`,
   `alt-text-generation`, `direct-answer-optimization`, `backlink-list`,
   `competitor-battlecards`, `blog-post-draft`, `monthly-report`,
   `audit-report`) write to `artifacts`, not `findings`/`metrics`. There is
   currently no generic artifact list/review page — only the narrow
   same-run artifact summary inside a Finding's Fix stage. Building the
   generic Artifacts flow once (same move as `findings-data.ts` →
   Opportunities in the earlier round) means every later round touching an
   artifact-shaped module is cheap: a task-filtered view plus a sidebar
   link, not a new page shape.
2. **003–009 are grouped by sidebar workspace** (`NAV_GROUPS` in
   `Sidebar.tsx`: technical/content/answers/backlinks/search/ai), each
   sized similarly to round 001 (2–5 modules). Within a workspace, a round
   mixes whichever shapes (findings/metrics/artifacts) that workspace's
   remaining modules actually need — no new shape after round 002.
3. **010 (Reports) last** because `monthly-report`/`audit-report` are
   compiled, read-mostly deliverables most naturally built once the
   artifact-review pattern (002) and enough of the underlying
   findings/metrics views exist to link back to real evidence instead of
   an isolated report blob.

## Real data shape per module (source: `packages/tasks/src/*/index.ts`)

| Module | Writes to | Real key(s) |
| --- | --- | --- |
| gsc-technical-health | findings | `coverage_issue`, `indexing_issue` |
| sitemap-review | findings | `sitemap_empty`, `sitemap_fetch_error`, `sitemap_gsc_error`, `sitemap_gsc_warning`, `sitemap_not_submitted`, `sitemap_parse_error` |
| psi-cwv | metrics | `psi_cls`, `psi_inp`, `psi_lcp`, `psi_performance_score` |
| page-speed-recommendations | artifacts | `kind: "page_speed_recommendations"` |
| on-page-content-health | artifacts | `kind: "content_health_triage"` |
| internal-linking-audit | findings | `broken_internal_link`, `unreachable_internal_link` |
| internal-linking-remediation | artifacts | `kind: "internal_linking_remediation"` |
| ai-crawler-audit | findings | `crawler_access_blocked`, `empty_csr_shell`, `fetch_failed` |
| schema-validation | findings | `schema_malformed_json` |
| schema-generation | artifacts | `kind: "schema_json"` |
| ai-discovery-files-audit | findings | `ai_discovery_file_implausible`, `ai_discovery_file_malformed`, `ai_discovery_file_missing`, `fetch_failed` |
| image-alt-audit | findings | `missing_alt_text` |
| alt-text-generation | artifacts | `kind: "image_alt_text"` |
| direct-answer-optimization | artifacts | `kind: "direct_answer_suggestions"` |
| ai-citation-setup-suggestion | findings | `ai_citation_setup_suggestion` |
| backlink-audit | metrics | `backlinks_summary` |
| backlink-list | artifacts | `kind: "backlink_list"` |
| keyword-research | findings + metrics | finding `keyword_opportunity`; metric `keyword_search_volume` |
| rank-tracking | findings + metrics | finding `keyword_not_ranked`; metric `serp_rank_position` |
| competitor-serp-benchmark | findings + metrics | finding `keyword_not_ranked`; metrics `serp_rank_position`, `serp_share_of_voice` |
| ai-citation-tracking | findings | `ai_citation_content_gap`, `ai_citation_discovered_competitor`, `ai_citation_persona_variants`, `ai_citation_prompt_highlights`, `ai_citation_query_fan_out`, `ai_citation_web_query_insight` |
| competitor-battlecards | artifacts | `kind: "competitor_battlecard"` |
| blog-post-draft | artifacts | `kind: "blog_post_draft"` |
| monthly-report | artifacts | `kind: "monthly_report"` |
| audit-report | artifacts | `kind: "audit_report"` |

Real `artifacts` schema (`packages/db/migrations/0002_artifacts.sql` +
`0004_artifacts_lint_gate.sql`): `id`, `tenant_id`, `run_id`, `kind`,
`period_start`, `period_end`, `storage_ref`, `generated_at`, `content`
(TEXT — plain text/markdown, not JSON, confirmed in `blog-post-draft`),
`status` (`pending_review`/`lint_failed`/`approved`), `attempt_count`,
`lint_output`, `approved_at`. RLS enabled, same `tenant_id` policy as every
other tenant-scoped table.

## Gating (unchanged)

Each round still needs my independent live-data verification and go-ahead
before the next round's prompt gets relayed — this roadmap sequences the
plan, it does not pre-authorize rounds 002–010 to run back-to-back.
