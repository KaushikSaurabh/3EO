**Implemented directly by Claude, not relayed to Codex (see ROADMAP.md).
Real scope deviated from the plan below**: `core-web-vitals` moved to
round 013 (pure metrics, no findings table, doesn't fit monitor's
data+rail split) and `on-page-content-health` moved to round 015 (pure
`WorkspaceArtifacts`, same reasoning). The 8 pages actually built: GSC
technical health, sitemap monitoring, internal-link audit, and all five
AEO audits (crawler access, schema validation, discovery files,
image alt-text, citation setup) via the shared `AnswersAuditPage`. The
rail renders a real severity breakdown via a new
`fetchFindingsSeverityBreakdown` (`findings-data.ts`), not a fabricated
trend, since none of these 8 tasks have a correlated metric_key.

# Task 012 — "Monitor" shape layout

Read `apps/web/codex-tasks/REFERENCE.md` and round 011's doc first — round
011 (shared panel/typography/button chrome) is a hard prerequisite, this
round builds on it. Read `apps/web/signal/module-views.js`'s `body()`
function yourself for the real reference layout (`f==='monitor'` branch)
before starting, don't rely on this doc's paraphrase alone.

## Real Signal pattern being adopted

```css
.module-composition.monitor { grid-template-columns: minmax(0,1fr) 320px; }
.module-composition.monitor .history-sheet { border-left: 1px solid var(--line); padding-left: 24px; }
```

DOM order: main content (findings/observations) first, a 320px-wide
history rail second, laid out side by side on wide screens, stacking on
narrow ones (reuse round 003's existing responsive breakpoint pattern,
don't invent a new one).

## Pages in scope (Signal's real `monitor` family)

`/technical/gsc-health`, `/technical/sitemap`, `/technical/core-web-vitals`,
`/content/on-page-health`, `/content/internal-links` (the findings side —
`internal-linking-remediation`'s artifact section stays as a
`WorkspaceArtifacts` block, not forced into this shape), `/answers/crawler-access`,
`/answers/schema-validation`, `/answers/discovery-files`,
`/answers/image-alt-text`.

## The real constraint — don't fabricate a history rail

Signal's fixture gives every monitor-family module a metric trend in the
history rail. Our real backend doesn't have that for most of these:

- **`/technical/core-web-vitals`** already has real `psi_cls`/`psi_inp`/
  `psi_lcp`/`psi_performance_score` series (built in round 003). This page
  can use a real history rail showing real trend data — reuse the
  existing `fetchMetricDimensions`/`fetchMetricSeriesWithDimensions` calls
  already in that page, just re-laid-out into the 320px rail instead of
  the current stacked panels.
- **Every other page in this round's scope has no correlated metric_key**
  (confirmed: `gsc-technical-health`, `sitemap-review`, `ai-crawler-audit`,
  `schema-validation`, `ai-discovery-files-audit`, `image-alt-audit` are
  pure findings-only tasks per `packages/tasks/src/*/index.ts` — no
  `metrics` table writes). For these, **do not** invent a trend chart.
  Use the 320px rail for something real instead: a severity/status
  breakdown computed from the findings already fetched for that page
  (e.g. count by severity, open vs. resolved count — derived from the
  same `FindingListItem[]` the main table already has in memory, no new
  query), or real contextual links (e.g. link to the paired remediation
  page where one exists, like `/content/internal-links` → its own
  remediation section). If neither produces something real and useful for
  a given page, a narrower single-column layout for that page is more
  honest than an empty decorative rail — use your judgment per page and
  say what you chose and why in the progress report.

## What's unchanged

Every `fetchFindingsList`/`fetchMetricSeries*` call these pages already
make stays exactly as-is — this round reorders/re-wraps already-fetched
data into the new grid, it does not fetch anything new except reusing
existing in-memory data for the severity/status breakdown described
above. No `*-data.ts` file changes expected; if the severity/status
breakdown genuinely needs something the already-fetched `FindingListItem[]`
doesn't carry, say so rather than adding a query yourself.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`. State explicitly, per page, what the history
rail shows and why (real metric trend / real severity breakdown / omitted
with reasoning) — this is the part most at risk of fabrication, document
it carefully. Stop after this task.
