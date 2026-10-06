# Codex reference — read this once, every round

This is the stable reference for all Next.js module-building rounds in `apps/web`. Individual task docs in this same folder (`codex-tasks/NNN-*.md`) give the specific scope for one round; this doc gives the conventions that don't change round to round. Read this first, then the current numbered task doc.

## What exists already (don't rebuild it)

- `apps/web/src/app/page.tsx` + `src/lib/overview-data.ts` — Overview, the first real page.
- `apps/web/src/app/opportunities/page.tsx`, `src/app/findings/[id]/page.tsx`, `src/app/findings/[id]/[stage]/page.tsx` + `src/lib/findings-data.ts`, `src/lib/finding-page-data.ts`, `src/lib/finding-presentation.ts` — the Opportunities list and Finding detail/evidence/fix/impact flow.
- `apps/web/src/components/Sidebar.tsx`, `src/app/layout.tsx` — the shell. "Overview" and "Work queue" are real links; the 8 workspace groups are visibly present but marked "soon" until their pages exist.
- `apps/web/signal/` — the frozen static Signal mockup. Reference for visual/IA intent only, never code to port literally (hash routes, not real Next.js routing).
- `apps/web/signal/handoff/SCREEN_MAP.md` and `MODULE_MAP.md` — the approved route/task mapping for the full 28-module catalog.

Read the existing pages above as the real pattern to match before writing anything new — don't invent a different structure.

## Hard conventions, every round

1. **Claude owns the data layer, you own the pages/components.** Files under `apps/web/src/lib/*-data.ts` (e.g. `findings-data.ts`, `overview-data.ts`, `metrics-data.ts`) are written and independently verified against real production data before being handed to you. Never modify them or add exports without flagging why in your own progress report. Each task doc tells you exactly which data-layer file(s) and exported function signatures are the confirmed contract for that round.
2. **Deep-import `@3eo/db`, never the barrel.** `import { withTenant } from "@3eo/db/src/client.js"` and `import type { Database } from "@3eo/db/src/types.js"` — not `from "@3eo/db"`. The barrel's `index.ts` also re-exports a dev-only `dev-db.ts` that pulls in `embedded-postgres`'s platform-specific optional binaries, which breaks the production webpack build. This is already fixed in every existing data-layer file; keep doing it in new ones only if a task doc asks you to write one.
3. **Every live-data page**: Server Component, `export const dynamic = "force-dynamic";` — never pre-rendered/cached, this is live findings/metrics/artifacts data.
4. **Design tokens**: CSS custom properties already defined in `apps/web/src/app/globals.css` — `--canvas/--paper/--pearl/--ink/--muted/--line/--accent/--seo/--violet/--geo/--orange/--green/--red`. Add new scoped styles to this same file (see the existing `.findings-*`/`.finding-*` rules for the pattern) rather than a new stylesheet.
5. **Timestamps**: use a pinned locale, never a bare `toLocaleDateString()`/`toLocaleString()` — this project hit a real React hydration-mismatch bug from exactly that omission earlier. Match `finding-presentation.ts`'s `timestamp()` helper's approach (explicit locale + explicit `timeZone: "UTC"`).
6. **Never fabricate data.** If a metric series is empty, a finding has no artifacts, or a module's real data contract doesn't support something the Signal mockup shows, say so plainly in the UI (an honest empty/limitation state) and in your own progress report. This project's standing rule throughout: no invented fixture data presented as real.
7. **Severity/status colour mapping** is already established (`SEVERITY_COLOR` in `finding-presentation.ts`, `ARTIFACT_STATUS` in `FindingDetail.tsx`) — reuse or extend it, don't invent a parallel system.
8. **Sidebar**: when a task doc's new page makes a "soon" workspace group real, update its entry in `Sidebar.tsx` to a real link, matching how "Work queue" was already converted. Leave every group not covered by the current task doc as-is.

## Verification required every round

Run the real production build and paste the real output:

```
cd apps/web && npm run build
```

It must compile and type-check clean. **Do not start the dev server** — the host machine's memory is genuinely tight; Claude verifies against live production data independently after your round. Do not touch `packages/db`, `packages/tasks`, `apps/runner`, or any migration — this is Next.js UI work only, consuming already-built and already-verified data layers.

## Reporting

Write or update `apps/web/CLAUDE_PROGRESS.md` in the same style as the existing one: status, implemented routes/behavior table, data contract used, honest limits, exact file manifest (added/modified), actual verification output, and what's deliberately left for the next round. This has worked well so far — keep doing it.

## Stop after each task doc

**Do only the scope in the current numbered task doc, then stop.** Do not continue to a task you expect to come next, and do not re-scope or expand the current one. Claude reviews and independently verifies each round against live production data before authorizing the next task doc.
