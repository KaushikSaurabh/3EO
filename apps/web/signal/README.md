# Signal — 3EO workspace prototype

## Open

From the monorepo root:

```powershell
npm run dev:signal --workspace=@3eo/web
```

Open **http://127.0.0.1:4310/**. The server is loopback-only; `PORT` overrides 4310. Alternatively, open `C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\index.html` directly. No installation or network connection is needed to view the mockup.

Use **Reset demo** in the footer to clear saved review decisions. State otherwise persists within the browser session.

## This revision

Latest pass: replaced the shared metric-card layout with six workspace compositions: monitoring (resource table with compact history), analytics (trend then drilldown), research (scope and comparison table), drafting (assignment beside review targets), competitive intelligence (coverage and source inspection), and reporting (report narrative alongside evidence). Every module now has observation filtering, row inspection, adjustable chart history, an Execution tab, scope editing, CSV export, and local sample-run controls. **Demo states** exposes Ready / First run / Running / Failed / Stale; retry and cancel work locally. Existing draft editors and the finding-to-impact journey remain connected.

All results remain fixed fixtures. Scope changes are explicitly labelled and do not fabricate new observations. Metered estimates are illustrative; sample runs make no external requests. A shared cross-pillar page-detail workspace remains a future extension; current observation inspectors link into the relevant finding or draft.

Additional exact paths:

```text
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\module-views.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\studio.css
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\test_module_flows.py
```

Additional screenshots in `verification/`: `monitor-module-desktop.png`, `draft-module-desktop.png`, `report-module-desktop.png`, `analytics-module-desktop.png`, and `competitive-module-desktop.png`.

Two independent GPT-6 Luna reviews examined visual design and the user journey. Their strongest findings were competing colour systems, repeated card treatments, cramped navigation, shallow secondary modules, and missing context between a finding and its draft. A subsequent main-agent screen review corrected mobile header compression, module chart semantics, a mismatched blog destination, and the editorial confirmation interaction.

- **Calmer colour and clearer hierarchy.** Pearl navigation, a warm neutral canvas, dark green actions, and distinct steel/plum/bronze data series. A shared health/history surface replaces separate score tiles. The priority action appears before secondary analytics.
- **Different layouts for different work.** An editorial review list on Overview; a searchable, grouped module directory; evidence tables with a contextual side rail; and a review queue beside a focused draft editor. Panels no longer all receive the same visual weight.
- **A usable compact sidebar.** Nine destinations grouped by purpose. No visible sidebar scrollbar. All destinations fit at tested desktop heights of 600, 768, and 900px; scrolling remains available for accessibility and smaller screens.
- **Depth with a way back.** All 28 module workspaces include distinct observations, interactive history, execution steps, and a next action. Findings retain their entry context. The main investigation resumes from Overview. Ctrl/Cmd K searches modules and findings.
- **Review is separate from resolution.** Approval leads to developer handoff, then an explicit demo implementation checkpoint, then a clearly labelled recheck scenario. Measured health remains 74. Four draft editors have matching content; the blog’s failed quality check requires an explicit editorial confirmation before approval.

## Try these paths

1. **Overview → Investigate issue → Inspect evidence → Review fix → Approve fix plan → Mark implemented in demo → Preview successful recheck.** In Evidence, open affected-URL rows to see captured observations. Return to Overview midway to resume.
2. **All modules → search “rank” → Rank tracking → Investigate indexing loss.** The investigation offers a return to Rank tracking.
3. **Find anything → “schema” → Schema generation → Review author schema.** Edit, approve, and download the actual schema draft.
4. **All modules → Blog post drafts → Revise blog draft.** Edit the flagged text, save, record the editorial checks, and approve the handoff.
5. **AI visibility:** toggle five engine series and inspect citation evidence. **Opportunities:** filter recurring/resolved findings and open secondary evidence/fix pages. **Activity:** inspect module-specific execution steps and open the corresponding workspace.

Charts support hover and keyboard inspection: focus a chart and use Left/Right, Home/End, or Escape. Overview also supports date range, clicks/impressions, and pillar-series controls. Downloads are local files.

## Reference and scope

The original Signal direction studied Semrush’s [Intergalactic repository](https://github.com/semrush/intergalactic), [line charts](https://developer.semrush.com/intergalactic/data-display/line-chart/line-chart), [legends](https://developer.semrush.com/intergalactic/data-display/chart-legend/chart-legend), [tables](https://developer.semrush.com/intergalactic/table-group/data-table/data-table), and [filter patterns](https://developer.semrush.com/intergalactic/filter-group/filter-rules/filter-rules). This implementation uses those analytical UX principles and local D3 path/shape libraries, not installed Semcore React components. D3 licenses are included. Previous design directions were not opened or reused.

This is the authorised **static HTML/CSS/JavaScript mockup** under the future Next.js workspace. It is not a production Next.js implementation. There is no backend access, task execution, publication, authentication, tenant switcher, or billing. All metrics, dates, module records, findings, drafts, costs, and gains are illustrative. The 28-module catalog is a design fixture, not a verified production-registry snapshot. Module histories are illustrative daily snapshots; Activity cadences illustrate possible schedules rather than actual executions. Secondary findings show representative evidence rows, not exhaustive exports.

The 40/30/30 score weights and potential gains are design assumptions. The 82-point scenario is not an observed improvement. Citation absence and indexing evidence are observed within the fixtures; causality between them is labelled as an inference. Draft approval and editorial confirmations only change local demo state.

The module namespace leaves room for verified crawler logs; future Explore and agent/MCP access can be added without changing the finding/metric/artifact model. Those future features are not implemented. No unrelated backend bugs were investigated or noted.

## Verification

```powershell
npm run test:signal --workspace=@3eo/web
# Verify the live-server version as well:
python apps/web/signal/tests/test_interactions.py http://127.0.0.1:4310/
python apps/web/signal/tests/test_workspace.py http://127.0.0.1:4310/
# Refresh representative screenshots:
python apps/web/signal/tests/capture_review.py
```

Python Playwright and Chromium are required for tests and are available in this workspace. Tests cover the primary resolution journey, all 28 module workspaces and run records, eight secondary findings, four draft editors, resume/contextual return, editorial gating, chart interaction, filters, exports, session persistence, HTML escaping, sidebar fit, and desktop/mobile overflow. The live-server suite checks restricted paths, methods, and asset types. Browser errors and unexpected external requests fail the relevant suites. Current screenshots are in `verification/` and were visually reviewed.

Security scope: no credentials or backend imports; no external requests or writes. Editable draft and scope text is HTML-escaped. The preview server exposes only ten allowlisted assets, rejects writes, and supplies CSP/MIME protections. Session storage contains demo state only.

## Exact paths for this revision

```text
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\package.json
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\index.html
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\signal.css
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\signal.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\module-data.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\workspace.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\serve.mjs
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\README.md
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\test_journey.py
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\test_workspace.py
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\capture_review.py
```

Existing `tests/test_interactions.py` and local `vendor/` libraries are retained. Screenshot outputs, all under `C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\`:

```text
overview-desktop.png       overview-mobile.png
modules-desktop.png        modules-mobile.png
rank-module-desktop.png    module-mobile.png
schema-editor-desktop.png  content-mobile.png
blog-editor-desktop.png    schema-finding-desktop.png
engines-desktop.png        finding-desktop.png
finding-mobile.png         evidence-desktop.png
fix-desktop.png            impact-desktop.png
impact-approved-desktop.png
```
