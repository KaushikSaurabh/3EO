# Task 007 — Backlinks workspace

Read `apps/web/codex-tasks/REFERENCE.md` first. Reuses the metrics flow
(round 001) and artifacts flow (round 002) — no new page shape.

## Scope

- **Backlink audit** (`backlink-audit`) — metrics: `backlinks_summary`.
  Despite the name this module writes a metric, not findings — check the
  real stored value shape (a single summary metric vs. a breakdown) before
  assuming it plots as a simple trend line the way GSC/GA4 metrics do; a
  "summary" key may be a single current snapshot rather than a daily
  series, and the page should render whatever it actually is, not force a
  trend chart onto a snapshot.
- **Backlink list** (`backlink-list`) — artifact, `kind: "backlink_list"`.
  Check the real stored `content` shape (likely a list of links/domains,
  not prose) before picking a presentation — a table is probably right,
  but confirm against the real data rather than assuming.

## Confirmed data contract — do not modify

One real gap found and fixed (2026-10-07): `metrics-data.ts` gained
`fetchMetricSeriesWithDimensions(db, tenantId, metricKey, limit = 90):
Promise<{period_date, value, dimensions: Record<string, unknown>}[]>` —
a scoped addition, `MetricPoint`/`fetchMetricSeries` are unchanged for
every other round.

**`backlinks_summary` is not a plain number series.** Verified live: 2
real points so far (2026-09-25, 2026-10-02), `dimensions_hash: "none"`
(single series, not a psi-cwv-style multi-series case), but each point's
real `dimensions` carries extra fields beyond `value`:

```json
{ "value": "335381.000000", "dimensions": { "rank": 51, "referringDomains": 2983, "backlinksSpamScore": 15 } }
```

`value` is the total backlink count. `dimensions.rank`/`.referringDomains`/
`.backlinksSpamScore` are real additional metrics for the same period —
use `fetchMetricSeriesWithDimensions` (not plain `fetchMetricSeries`) so
these aren't silently dropped. With only 2 points, this is closer to "two
recorded snapshots" than a rich trend — present it honestly as that scale,
don't force a 90-point chart aesthetic onto 2 real points.

`backlink_list` artifacts: reuses round 002's `artifacts-data.ts`
unchanged (`fetchArtifactsList`/`fetchArtifactDetail`, `kind:
"backlink_list"`). Confirmed live: 2 real rows, both `pending_review`,
`content` null, `storage_ref` real JSON (`{target, fetchedAt, items:
[{urlFrom, urlTo, anchor, dofollow, firstSeen, lastSeen, domainFromRank,
backlinkSpamScore, isNew, isLost}, ...]}`) — round 002's `ArtifactContent`
already renders this correctly (confirmed in round 002 verification), so
link into `/studio/[id]` rather than rebuilding a second renderer, same
pattern every round since 003 has used.

## Build

- `apps/web/src/app/backlinks/page.tsx` (or two sections of one page —
  your call, explain it): the `backlinks_summary` snapshots via
  `fetchMetricSeriesWithDimensions` (total + rank + referring domains +
  spam score, honestly presented at real 2-point scale, not a forced
  trend chart), and the `backlink_list` artifacts via `WorkspaceArtifacts`
  (the shared component rounds 004/006 already built) linking into
  `/studio/[id]` for full review.
- Sidebar: "SEO · Backlinks" (`backlinks` in `NAV_GROUPS`) becomes real.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
