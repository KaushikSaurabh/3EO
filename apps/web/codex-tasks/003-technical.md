# Task 003 — Technical SEO workspace

Read `apps/web/codex-tasks/REFERENCE.md` first. This round reuses the
findings flow (existing), the metrics/trend flow (existing since round
001), and the artifacts flow (round 002) — no new page shape.

## Scope

Three modules behind the "Technical SEO" sidebar group:

- **GSC technical health** (`gsc-technical-health`) — findings:
  `coverage_issue`, `indexing_issue`.
- **Sitemap monitoring** (`sitemap-review`) — findings: `sitemap_empty`,
  `sitemap_fetch_error`, `sitemap_gsc_error`, `sitemap_gsc_warning`,
  `sitemap_not_submitted`, `sitemap_parse_error`.
- **Core Web Vitals** (`psi-cwv` + `page-speed-recommendations`) — a
  non-1:1 module (confirmed in `MODULE_MAP.md`'s own notes): `psi-cwv`
  writes metrics (`psi_cls`, `psi_inp`, `psi_lcp`, `psi_performance_score`)
  and `page-speed-recommendations` writes an artifact
  (`kind: "page_speed_recommendations"`). One page, two data sources.

## Confirmed data contract — do not modify

All three existing data-layer files already cover this round. One real
gap was found and fixed (2026-10-07): `metrics-data.ts`'s `fetchMetricSeries`
now takes an optional 5th `dimensionsHash` param, and a new
`fetchMetricDimensions(db, tenantId, metricKey)` export discovers real
dimension series instead of guessing. Full current signatures:

```ts
// findings-data.ts (unchanged, already supports this round)
fetchFindingsList(db, tenantId, filters: { status?, severity?, taskId? }, limit, offset): Promise<{ items, total }>

// metrics-data.ts (extended)
export interface MetricDimension { dimensions_hash: string; dimensions: Record<string, unknown>; }
fetchMetricDimensions(db, tenantId, metricKey): Promise<MetricDimension[]>
fetchMetricSeries(db, tenantId, metricKey, limit = 90, dimensionsHash?: string): Promise<MetricPoint[]>
fetchMetricSeriesMulti(db, tenantId, metricKeys, limit = 90): Promise<Record<string, MetricPoint[]>>
// (fetchMetricSeriesMulti is unchanged - no dimensionsHash param - don't use
// it for psi_* keys, see below)

// artifacts-data.ts (round 002, unchanged - page_speed_recommendations is
// already viewable at /studio?kind=page_speed_recommendations)
```

**`psi-cwv` is genuinely multi-dimensional — verified live, not assumed.**
All four of its metric_keys (`psi_cls`, `psi_inp`, `psi_lcp`,
`psi_performance_score`) currently have exactly two concurrent series:
`dimensions_hash` `"desktop_lab"` and `"mobile_lab"`
(`dimensions: {source:"lab", strategy:"desktop"|"mobile"}`). Call
`fetchMetricDimensions` first, then call `fetchMetricSeries` once per real
`dimensions_hash` it returns (two calls per metric_key here) — **do not**
call `fetchMetricSeriesMulti` for these four keys, it has no dimension
param and would interleave desktop and mobile values into one broken
series. Build two side-by-side trend panels per metric (desktop / mobile),
not one mixed line.

Real confirmed production state (2026-10-07, one pilot tenant):

- `gsc-technical-health` findings: only `coverage_issue` (warning, 1 row)
  and `indexing_issue` (warning, 1 row) exist right now — no `error`
  severity has fired yet. Build the populated case for both; don't assume
  more volume than this tiny pilot actually has.
- `sitemap-review` findings: `sitemap_fetch_error` (error, 31 rows) and
  `sitemap_not_submitted` (warning, 31 rows) exist; `sitemap_empty`,
  `sitemap_gsc_error`, `sitemap_gsc_warning`, `sitemap_parse_error` (all
  real possible finding_types per the task source) have zero rows right
  now — handle their absence as a normal empty case, not an error.
- `psi_cls`/`psi_inp`/`psi_lcp` are raw Core Web Vitals units (CLS is a
  unitless score ~0–1, INP/LCP are milliseconds, real values seen up to
  ~5700ms) — **do not** format them as percentages or 0–100 scores.
  `psi_performance_score` is the one 0–100 score among the four.
- `page_speed_recommendations` currently has 2 real rows, both
  `lint_failed`, already fully viewable via round 002's Studio at
  `/studio?kind=page_speed_recommendations` — this round just needs to
  link there, not rebuild artifact rendering.

## Build

- `apps/web/src/app/technical/gsc-health/page.tsx` (or similar — use your
  judgment on the exact route name, explain the choice) — findings list
  filtered with `fetchFindingsList`'s `taskId: "gsc-technical-health"`
  (the real string — same as the task module's own name, not a looked-up
  ID), reusing the Opportunities list presentation.
- `apps/web/src/app/technical/sitemap/page.tsx` — same pattern,
  `taskId: "sitemap-review"`.
- `apps/web/src/app/technical/core-web-vitals/page.tsx` — call
  `fetchMetricDimensions` for each of the four `psi_*` keys, then
  `fetchMetricSeries` per real returned `dimensions_hash` (two series per
  metric here — desktop/mobile), rendered as two side-by-side trend panels
  per metric (reuse `AnalyticsPage`/`MetricTrend` from round 001 if the
  shape fits, extended for two series instead of one — or a new small
  component if that's a cleaner fit, your call). Get units right per the
  real data above — `psi_performance_score` is 0–100, the other three are
  raw CWV units, not percentages. Link to
  `/studio?kind=page_speed_recommendations` for the paired artifacts
  instead of rebuilding artifact rendering.
- Sidebar: "Technical SEO" (`technical` in `NAV_GROUPS`) becomes real,
  linking to whichever of the three pages makes sense as the group's
  primary destination — use your judgment, explain the choice, and make
  sure the other two are reachable too (sub-nav, or three separate
  workspace links — your call, explain it).

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
