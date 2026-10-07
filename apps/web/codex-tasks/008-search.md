# Task 008 — Search intelligence workspace (remainder)

Read `apps/web/codex-tasks/REFERENCE.md` first. Search analytics (this
workspace's other module) is already done in round 001. Reuses the
findings flow and metrics flow — no new page shape.

## Scope

- **Keyword research** (`keyword-research`) — finding
  `keyword_opportunity`; metric `keyword_search_volume`.
- **Rank tracking** (`rank-tracking`) — finding `keyword_not_ranked`;
  metric `serp_rank_position`.
- **Competitor SERP benchmark** (`competitor-serp-benchmark`) — finding
  `keyword_not_ranked` (same finding_type as rank-tracking — filter by
  `task_id`, not just `finding_type`, same caveat as round 005's shared
  `fetch_failed`); metrics `serp_rank_position` (shared key with
  rank-tracking — likely distinguished by `dimensions_hash`, e.g. per
  competitor domain; check real dimension values before assuming a single
  series) and `serp_share_of_voice`.

## Confirmed data contract — do not modify

One real gap found and fixed (2026-10-07): `metrics-data.ts`'s
`fetchMetricSeriesWithDimensions` gained an optional 5th
`dimensionsHash` param, same shape as `fetchMetricSeries`'s:

```ts
fetchMetricDimensions(db, tenantId, metricKey): Promise<{dimensions_hash, dimensions}[]>
fetchMetricSeriesWithDimensions(db, tenantId, metricKey, limit = 90, dimensionsHash?: string): Promise<{period_date, value, dimensions}[]>
fetchFindingsList(db, tenantId, { status?, severity?, taskId }, limit, offset)
```

Real confirmed production state (2026-10-07, one pilot tenant) —
**very uneven across these three modules, build what's actually there**:

- **`rank-tracking` is completely empty right now**: zero
  `keyword_not_ranked` findings, zero `serp_rank_position` metric rows.
  Both the findings and metrics sides need the honest empty state.
- **`competitor-serp-benchmark` is also completely empty right now**:
  zero findings (shares `keyword_not_ranked` with rank-tracking, but has
  none of its own), zero `serp_rank_position` rows for this task_id, zero
  `serp_share_of_voice` rows. Same full honest-empty treatment.
  `serp_rank_position`'s real dimension shape (per-competitor or
  otherwise) **cannot be confirmed yet** since no rows exist for either
  task_id — still call `fetchMetricDimensions` first rather than
  hardcoding an assumption, that's the correct habit regardless of
  whether it currently returns anything.
- **`keyword-research` has real, rich data** — this is where the actual
  build effort goes this round:
  - 2 real `keyword_opportunity` findings (info severity, open).
  - `keyword_search_volume` is genuinely multi-series **and** dimension-rich
    at once: real `dimensions_hash` values are the literal keyword strings
    (`"seo"`, `"phone"`, `"watch"`, `"lkjhgfvbnm"` — yes, one is a nonsense
    test keyword, render it as real recorded data, not a bug to hide), each
    carrying real `dimensions: {keyword, cpc, competition}`. `cpc` is
    genuinely nullable (`lkjhgfvbnm`'s is `null` — a real recorded "no CPC
    data" state, not missing data to paper over). `competition` is a string
    enum (`"LOW"`/`"HIGH"` seen live). 4 keywords × 2 dates each = 8 rows
    total right now. Call `fetchMetricDimensions` to discover the real
    keyword list, then `fetchMetricSeriesWithDimensions` per keyword
    (passing its real `dimensions_hash`) — same pattern round 003 already
    used for psi-cwv's desktop/mobile split, just with keywords instead of
    devices, and with extra per-point fields like round 007's backlinks.

## Build

- `apps/web/src/app/search/keyword-research/page.tsx` — the 2
  `keyword_opportunity` findings (reuse `FindingsListPage`) plus a
  per-keyword `keyword_search_volume` breakdown (4 real keywords, each
  with its own small series/latest value, cpc and competition shown
  honestly including the null-cpc and nonsense-keyword cases above).
- `apps/web/src/app/search/rank-tracking/page.tsx` — honest empty findings
  + honest empty metric state, built correctly even with nothing to show.
- `apps/web/src/app/search/competitor-benchmark/page.tsx` — same, honest
  empty state across findings and both metric keys.
- Sidebar: these join "SEO · Search intelligence" (`search` in
  `NAV_GROUPS`) alongside round 001's Search analytics link — use your
  judgment on hub vs. flat links, explain it.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
