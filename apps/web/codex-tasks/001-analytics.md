# Task 001 — Analytics group (3 modules)

Read `apps/web/codex-tasks/REFERENCE.md` first for the conventions below — this doc only covers what's specific to this round.

## Scope

Build the three "analytics" workspace modules per `apps/web/signal/handoff/MODULE_MAP.md`: **Search analytics** (`gsc-health`), **GA4 analytics** (`ga4-analysis`), **Composite health** (`health-score`). These are trend/chart pages, not list/detail pages like Opportunities — a different, simpler shape: one time-series per metric, rendered over time.

## Confirmed data contract — do not modify

`apps/web/src/lib/metrics-data.ts`, already built and independently verified against real production data:

- `fetchMetricSeries(db, tenantId, metricKey, limit = 90)` -> `MetricPoint[]` where `MetricPoint = { period_date: string, value: string }`, ordered newest-first.
- `fetchMetricSeriesMulti(db, tenantId, metricKeys: string[], limit = 90)` -> `Record<string, MetricPoint[]>`.

Real confirmed `metric_key` values (verified against the actual task source, not guessed):
- `gsc-health`: `gsc_clicks`, `gsc_impressions`, `gsc_ctr`, `gsc_position`
- `ga4-analysis`: `ga4_sessions`, `ga4_active_users`, `ga4_conversions`, `ga4_engagement_rate`
- `health-score`: `health_score_overall`, `health_score_seo`, `health_score_aeo`, `health_score_geo`

**Real state in production right now, confirmed live**: `health_score_overall` and `health_score_seo` (and very likely `_aeo`/`_geo`) currently return an **empty array** — the health-score task hasn't produced real output in production yet. `ga4_sessions`/`gsc_clicks`/`gsc_ctr` have real sparse data (small numbers, a low-traffic pilot site — don't be surprised by values like 0-3 per day, that's real, not a bug). Build the composite-health page's empty state carefully and honestly for this real case, not as a hypothetical edge case — it's the actual current state of the live data.

`value` is a numeric string (e.g. `"1.000000"`), not a number — same NUMERIC-as-string pattern as everywhere else in this codebase. Parse with `Number()` where you need to chart or compare it.

## Build

- `apps/web/src/app/search-analytics/page.tsx` — `gsc_clicks`/`gsc_impressions`/`gsc_ctr`/`gsc_position`, one simple trend view per metric (your call on single-combined-view vs. a metric selector — look at how Overview already does its single health-score number-plus-trend treatment for the visual language to match, this doesn't need to be a complex multi-series chart).
- `apps/web/src/app/ga4-analytics/page.tsx` — `ga4_sessions`/`ga4_active_users`/`ga4_conversions`/`ga4_engagement_rate`, same shape.
- `apps/web/src/app/composite-health/page.tsx` — `health_score_overall` plus the three pillar breakdowns (`_seo`/`_aeo`/`_geo`). Given this is currently empty in production, this page's primary job today is rendering that honestly ("no health-score run yet", matching Overview's own existing wording for the same real state) — build the populated-state rendering too (it will show real data once the task actually runs), but do not fake data to make this page look more finished than Overview already honestly shows it to be.
- A minimal, real line/area representation of the series is enough (SVG is fine, no charting library needed at this scale — `MetricPoint[]` is already sorted and small). Don't add a new dependency for this.
- Update `Sidebar.tsx`: the "SEO · Search intelligence" group should real-link to `/search-analytics`, and the sidebar needs a sensible real link to `/ga4-analytics` and `/composite-health` too — use your judgment on the two groups these best fit per the existing `NAV_GROUPS` labels (`SEO · Content & structure` or elsewhere), or add them near "Overview"/"Work queue" if neither existing group fits well; explain your placement choice in the progress report rather than silently picking one.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server, update `CLAUDE_PROGRESS.md`, stop after this task.
