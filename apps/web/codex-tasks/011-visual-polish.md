# Task 011 — Visual polish pass (shared chrome, no new pages/data)

**This is round 1 of 6 (011-016) toward full structural parity with the
approved Signal design — see `ROADMAP.md`.** Rounds 012-016 rebuild each
page's actual layout using Signal's real per-module grid families
(monitor/analytics/research/drafting/report, read directly from
`signal/module-views.js`); this round is the shared chrome prerequisite
they're all built on top of (panels, typography, buttons, the sidebar's
real active-state). Chrome-only on purpose — don't restructure page
layout here, that's rounds 012-016's job, not this one's.

Read `apps/web/codex-tasks/REFERENCE.md` first. This round is different in
kind from 001–010: no new routes, no new data, no `*-data.ts` changes.
Every page already shares a small set of primitives (`globals.css`,
`Sidebar.tsx`, the per-workspace `*Nav.tsx` components, `FindingsListPage`,
`WorkspaceArtifacts`, `AnalyticsPage`/`MetricTrend`) — this round upgrades
those shared primitives so the visual improvement propagates to all 24
pages at once, not a page-by-page redesign.

## Why this round exists

The approved Signal mockup (`apps/web/signal/`) is a real, considered
design system: 950 lines of CSS across 6 files (`palette.css`,
`navigation.css`, `refinements.css`, `signal.css`, `studio.css`,
`tenancy.css`), with real card chrome, a distinct display-font type
scale, button variants, polished empty states, and (critically) a working
sidebar active-state. The real app only ever ported `palette.css`'s color
tokens — every page since has used one flat `globals.css` (247 lines) with
almost none of Signal's actual visual polish (confirmed: Signal has ~150
real `box-shadow`/`border-radius`/`grid-template`/`transition` rules;
the real app has 14). That gap was never a deliberate design decision —
this round closes it.

## A real functional gap, not just visual

`Sidebar.tsx` currently has **zero active-state logic** — plain `<a href>`
tags with inline `style={}` objects, no `aria-current`, no
pathname-aware highlighting at all. A user genuinely cannot tell which
section they're in from the sidebar today. Signal's own
`.sidebar nav a.active` pattern (inset accent bar + background tint +
bold text + colored icon) is the reference. Fix this for real, not just
cosmetically:

- Convert `Sidebar.tsx` to a Client Component (`"use client"`) using
  `usePathname()` from `next/navigation` — no new dependency, this is
  built into Next.js. Determine "active" per top-level link (`/`,
  `/composite-health`, `/opportunities`) and per workspace group (match
  if `pathname` starts with that group's destination route's first
  segment, e.g. `/technical/...` for the Technical SEO group).
- Replace the inline `style={}` objects with real CSS classes in
  `globals.css`, matching Signal's `.sidebar`/`.sidebar nav a`/
  `.sidebar nav a.active` pattern (pearl background, 6px-radius nav
  items, hover tint, active state with a left accent bar via
  `box-shadow: inset 3px 0 0 var(--accent)` or similar, bold text on
  active).
- Keep every existing `href`/route/label exactly as-is — this is a
  rendering/interaction fix, not an IA change.

## Visual chrome to add to `globals.css`

Grounded in Signal's real patterns (`apps/web/signal/signal.css`,
`refinements.css`) — adapt the *visual language*, don't port Signal's
exact class names/markup (its DOM structure differs from the real app's):

- **A real `--radius` token** (Signal uses `10px` for panels, `6px` for
  buttons/nav items) and apply it to the existing table-wrap containers,
  metric chart panels, and artifact/finding detail sections so they read
  as distinct cards rather than flush with the page background.
- **Button polish**: the existing `.findings-button` is one flat style.
  Add a secondary/outline variant (Signal's `.button.secondary`: white
  background, bordered, subtle hover) for less-primary actions (e.g.
  "Reset filters" if it's currently styled as a plain link and would read
  better as a button), and a subtle hover `transition` on the existing
  primary button — don't restyle every link into a button, just apply
  this where a real clickable action already exists.
- **Typography scale**: Signal's headings use a "Segoe UI Variable
  Display" stack with negative letter-spacing and `font-weight: 650` for
  `h1`/`h2`, and `font-variant-numeric: tabular-nums` for big numbers
  (health scores, metric latest-values). Apply the same display treatment
  to the real app's `h1`/`h2` and to the existing large metric-value
  elements (Overview's health score, `AnalyticsPage`'s latest-value,
  composite-health's score display) — this is a real, visible upgrade
  with zero markup changes, CSS only.
- **Empty states**: the existing `.findings-empty`/`.analytics-empty-metric`/
  `.content-empty`/`.technical-empty` states are left-aligned plain text.
  Give them Signal's `.empty-state` treatment (centered, generous padding,
  muted color, clear hierarchy) — still real text, no new copy invented.
- **Chart panel chrome**: wrap the existing SVG metric-trend panels
  (`AnalyticsPage`'s `.analytics-chart`, `MetricTrend`) in the same card
  chrome as the tables above, and lighten/dash the gridlines to match
  Signal's `.chart .gridline` treatment, rather than the current solid
  lines. **Do not** add JS-driven interactive tooltips or a charting
  dependency — the existing native-title-tooltip approach is deliberate
  (see `REFERENCE.md`'s "no new dependency" rule) and stays as-is; this
  is chrome/color/spacing polish only.
- **Table polish**: round the table-wrap container corners, keep the
  existing header-row background but match Signal's slightly cooler
  `#f3f5f1`-style tone instead of the current flatter pearl tone if it
  reads as an improvement — use your judgment, this is a small color
  tune, not a rebuild.

## What's explicitly out of scope

- No new routes, pages, or data-layer calls.
- No interactive/client-side charting (no hover tooltips beyond the
  existing native `<title>`, no new chart library).
- No redesign of page-level layout structure (e.g. don't rebuild
  Overview's composition into Signal's `hero-grid`/`score-card` grid —
  that's a bigger structural change than "polish" and would need its own
  scoped round if wanted later). Stay within each page's existing
  structure; change its *chrome*, not its *layout*.
- No changes to any `*-data.ts` file, `FindingsListPage`/
  `WorkspaceArtifacts`/`AnalyticsPage`'s actual data-fetching logic, or
  any backend/migration file.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`. Additionally for this round: list exactly
which shared files changed and which Signal source file/pattern each
change was adapted from (e.g. "active nav state adapted from
`signal/signal.css`'s `.sidebar nav a.active`"), so the visual intent is
traceable. Stop after this task — I'll verify by actually rendering and
looking at the pages (not just checking HTML text), since this round is
about appearance.
