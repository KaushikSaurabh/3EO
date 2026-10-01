# 3EO — Visibility, connected

One fresh design direction. The previous mockups and their supporting design files were not opened, reused, or modified. This directory is self-contained, with no runtime network dependency or backend connection.

## Open

Double-click `C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\index.html`.

Or, from the monorepo root:

```powershell
npm run dev:signal --workspace=@3eo/web
```

Open **http://127.0.0.1:4310**. This new command does not run the old preview. `PORT` can override 4310. The optional server binds only to loopback and serves an explicit asset allowlist.

## Try the complete journey

Overview → **Investigate issue** → **Inspect evidence** → switch between crawl/GSC, affected URLs, and AI answers → **Review fix** → check the URL-review box → **Approve fix plan** → **Preview successful recheck** → **Return to overview**.

Approval deliberately leaves the finding open and the observed score at 74. The 82-point outcome is a separately labeled scenario. No deployment, crawl, publication, or database write occurs.

Also try:

- Change the overview date range and clicks/impressions metric; turn on pillar detail.
- Hover charts or focus them and use Left/Right, Home/End, and Escape. Tooltips display real fixture values; missing values remain `n/a`.
- AI visibility: toggle all five engine series, inspect query evidence, open the competitor battlecard.
- Opportunities: filter pillar/status, inspect recurring versus resolved findings, search, and reset an empty result.
- Content & fixes: edit, save, approve, and download the answer draft. Approval persists in session storage where available; Reset demo clears it.
- Export the dated metric fixture, download the developer checklist, read the report, and inspect task runs and metered usage.

## Design decisions

- **Synthesis before inventory.** The entry page leads with health, history, and a prioritized next action. Search, answer readiness, and AI visibility retain detailed views beneath that shared overview.
- **The connection is the signature.** A visible SEO → AEO → GEO chain becomes an evidence-backed resolution flow. Observed noindex and citation records are distinguished from inferred discovery impact. Fix approval, implementation, and verified impact are separate states.
- **A working analytical identity.** Ink navigation, saturated cobalt emphasis, restrained violet/orange pillar colors, compact tables, and Bahnschrift display type paired with Segoe UI. Charts use angular data paths, explicit axes, contextual notes, and named series rather than decorative scores or progress bars.
- **Future room without fake features.** Explore and Agent access are visibly deferred. AI-crawler configuration evidence occupies a stable slot that can later include server-log verification. The shell has no login, billing, or tenant switcher.

## What Intergalactic informed

Studied the production repository, line-chart implementation examples, chart-legend guidance, data tables, filter rules, and design tokens before designing:

- [Production repository](https://github.com/semrush/intergalactic)
- [Line chart design](https://developer.semrush.com/intergalactic/data-display/line-chart/line-chart): straight segments, nearest-point guide, exact tooltip values, missing-data semantics.
- [Line chart examples](https://developer.semrush.com/intergalactic/data-display/line-chart/line-chart-code): D3-generated paths, area fill, hover line, multiple series.
- [Chart legend](https://developer.semrush.com/intergalactic/data-display/chart-legend/chart-legend): controls above the plot, checkboxes matching series colors, consistent order, all-hidden state retaining axes.
- [DataTable](https://developer.semrush.com/intergalactic/table-group/data-table/data-table) and [filter rules](https://developer.semrush.com/intergalactic/filter-group/filter-rules/filter-rules): compact evidence rows, explicit selections, useful empty state and reset.
- [Design tokens](https://developer.semrush.com/intergalactic/style/design-tokens/design-tokens): semantic palette shared across controls, charts, and pillar cues.

This is an **Intergalactic-informed implementation**, not an installation of `@semcore/ui` or a claim to use its React components. Local D3 path/shape distributions generate the chart geometry. Their ISC licenses are included. No Semrush code or visual asset is copied.

## Scope, fixtures, and implementation target

The requested static HTML/CSS/JS option was chosen to make the result immediately openable. Next.js App Router / TypeScript remains the implementation target; this round does not scaffold Next, change workspace dependencies, or implement data loading. Views use hash routes with direct links and browser history. The chart renderer, fixtures, and render functions are separated within `signal.js` for later component extraction.

All dates, observations, findings, prompts, drafts, cadence rows, and cost totals are invented. The catalog illustrates the requested 28-module surface; it is not a verified snapshot of the registry or production schedules. Comparison-period search data is a scaled fixture, not fetched history. Score weights (40/30/30), effort, and gains are design assumptions, not the production scoring contract. Citation fixtures use equal samples per engine, and rates agree with their denominators. The latest 250-answer sample includes 85 citations; the scholarship subset is 0/20.

No backend files were explored beyond the required project plans. No unrelated bugs were discovered or left unfixed.

## Verification and security review

```powershell
npm run test:signal --workspace=@3eo/web
# Optional: run the same interaction suite against the running preview server
python apps/web/signal/tests/test_interactions.py http://127.0.0.1:4310/
```

Tests require Python Playwright and its Chromium browser, already available in this workspace. Opening the mockup requires neither.

The main journey test was written and failed before implementation, then passed. A missing-value regression also failed before its fix. Browser checks cover the full journey, all 12 views, hover/keyboard/date/metric/legend interactions, filters, empty states, approval persistence, draft escaping, CSV download, and horizontal overflow at 1440px and 390px. Screenshots were rendered and visually inspected. No browser JavaScript errors or external requests are permitted by the checks.

Security scope: no credentials, backend imports, external fetches, task execution, or remote mutations. Editable draft text is escaped before HTML rendering. Downloads are local Blob files. The server allows only its six public assets, rejects writes, denies unrelated paths, disables network connections with CSP, and applies MIME protections. Session storage is demo-only and contains no secrets.

## File manifest (absolute paths)

Only the following manifest and fresh directory were changed/created:

```text
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\package.json
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\index.html
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\signal.css
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\signal.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\serve.mjs
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\README.md
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\vendor\d3-path.min.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\vendor\d3-path-LICENSE.txt
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\vendor\d3-shape.min.js
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\vendor\d3-shape-LICENSE.txt
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\test_journey.py
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\tests\test_interactions.py
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\overview-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\overview-mobile.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\engines-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\finding-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\finding-mobile.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\evidence-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\fix-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\impact-desktop.png
C:\Users\iamsk\Desktop\Gemini\ClaudeCode\3EO\apps\web\signal\verification\impact-approved-desktop.png
```
