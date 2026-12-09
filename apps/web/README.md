# 3EO client dashboard — three design directions

Open **[index.html](index.html)** directly in a browser. No install, server, account, or network access is required. Keep the directory together: the three HTML entry points use local `styles.css`, `mockups.js` and gallery preview images.

Optional local server, from the repository root:

```sh
npm run dev --workspace=@3eo/web
```

Then open http://127.0.0.1:3400. The server binds to loopback only. Stop with Ctrl+C.

## The real Next.js app and sign-in

Everything under `src/app` is the real app. It requires sign-in (Supabase Auth magic link); access is by invitation, decided by the `users` / `organization_members` tables.

1. `apps/web/.env.local` (gitignored) needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_SITE_URL` (the origin you open the app on). With any missing, the app fails closed: every page redirects to `/login`.
2. Supabase dashboard > Authentication > URL Configuration: set Site URL to the same origin and add `<origin>/auth/callback` to Redirect URLs. Without it the link will not land on the app.
3. Run it against the real database: `npm run web:dev` from the repo root (reads `SUPABASE_DATABASE_URL` from the root `.env`, serves http://localhost:3100).
4. The first owner is created with `npm run db:bootstrap-owner -- --email <e> --org "<org>" --brand "<brand>"` (idempotent). Everyone else is added by an owner or admin on Settings > People and access, then signs in with that email address.

Authorization lives in `src/lib/tenant-data.ts` (`fetchPilotTenant`): every page resolves its brand through it, and `src/lib/auth-guard.test.ts` fails if a page skips it. Do not deploy anywhere reachable without HTTPS and the production site URL set. Default Supabase email is rate-limited (a few per hour), so configure custom SMTP before real users.

## Hosting on Railway

**Live since 2026-12-09 at https://3eoweb-production.up.railway.app** (Railway project `incredible-abundance`, service `@3eo/web`). Railway offers one service per workspace package when it reads this repository: keep only `@3eo/web`. Deleting `@3eo/runner` matters most, because the scheduled checks already run from GitLab CI and a second runner would run every check twice.

`railway.json` at the repo root holds the build and start commands, so a Railway service pointed at this repository needs no command settings. Checked locally on 2026-12-09: `npm run build --workspace=@3eo/web` passes and the built app starts with `npm run start --workspace=@3eo/web` (it listens on `PORT`).

1. New Railway project > Deploy from GitHub repo > this repository, branch `master`. Leave the root directory as the repository root (the app is an npm workspace and needs the other packages).
2. Service > Variables. All five are needed. The three `NEXT_PUBLIC_` ones are read during the build, so set them before the first deploy:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | The Supabase pooler connection string (the value of `SUPABASE_DATABASE_URL` in the root `.env`). |
   | `NEXT_PUBLIC_SUPABASE_URL` | Same as in `apps/web/.env.local`. |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same as in `apps/web/.env.local`. |
   | `NEXT_PUBLIC_SITE_URL` | The public address of the app, for example `https://app.example.com`, with no trailing slash. |
   | `GOOGLE_SERVICE_ACCOUNT_EMAIL` | The `client_email` from the Google service account key. Brand settings shows it so clients can give it read access. The key itself is not needed by the web app. |

3. Service > Settings > Networking: generate a Railway domain or attach your own. Put that address in `NEXT_PUBLIC_SITE_URL` and redeploy (it is read at build time).
4. Supabase dashboard > Authentication > URL Configuration: set Site URL to the public address and add `<address>/auth/callback` to Redirect URLs. Sign-in links land nowhere without this.
5. Supabase dashboard > Authentication > SMTP: add a custom sender. The built-in one sends only a few emails an hour.
6. Open `<address>/login`, sign in, and check the Overview loads.

The scheduled checks do not run on Railway: they still run from GitLab CI. Do not set the Google key file or any provider keys on the web service.

## Directions

| Direction | Open | IA / navigation | Main tradeoff |
| --- | --- | --- | --- |
| Briefing | [briefing.html](briefing.html) | Stable sidebar: Briefing, Findings, Performance, Library, Automations. Synthesis → ranked action → evidence. | Strong owner overview; specialist tools are one level deeper. |
| Visibility atlas | [atlas.html](atlas.html) | Horizontal journey: Pulse, Demand, Access, Answers, Library, Activity. Query-centric evidence connects search demand to machine access to recommendation. | Excellent investigation; higher interpretation burden. |
| Workbench | [workbench.html](workbench.html) | Compact labeled rail: Today, Evidence, Library, Activity. Today has a prioritized docket beside a persistent artifact canvas. | Strong daily action/review workflow; less of a passive reporting homepage. |

All three contain a landing composition plus working navigation to secondary views. The same secondary evidence and fixtures are intentionally reused so information differences do not bias the comparison. No direction has been selected as the final design.

### Try these paths

- Briefing → Findings → Recurring / Resolved → expand evidence. Search by title, pillar or page.
- Briefing → Performance → choose 7 or 28 days; switch between search, competitors, backlinks, site readiness and AI answers.
- Atlas → click a query label in the engine matrix → inspect the capture and linked rewrite. Answers explains the sample denominator and missing captures.
- Workbench → select a draft → Evidence & history → Preview → Approve draft. State is in memory only; reload resets it.
- Select the alt-text draft: `lint_failed` blocks approval. Select internal links in Library: the artifact is already approved, but the finding remains open until a later crawl verifies implementation.
- Library → monthly report / audit report. These are real openable in-page previews, not nonfunctional download buttons.
- Automations / Activity → run failures, tier meanings, fractional-cent cost ledger and complete capability map.

## IA reasoning

Pillars describe the evidence; tiers describe the work's operating model. Neither is forced into a rigid page tree. A failed AI capture, a noindex finding and a draft answer may all matter to the same decision. Review is a distinct state, not a promise of publishing.

Briefing deliberately leads with the composite score but immediately interprets it and ranks three next moves. Performance groups specialist evidence behind lenses instead of putting thirty task names in the sidebar.

Atlas groups technical SEO and AEO accessibility together under Access. Demand contains GSC/GA4, keywords, ranks, backlinks and SERP comparisons. Answers brings citations, mentions and competitor discovery together; the selected query is the bridge into prepared content.

Workbench challenges the score as the dominant visual: it remains near the top, but the largest area is devoted to the decision the user can make today. Critical findings, reviewable drafts and lint failures stay visibly distinct. Evidence supports broad analysis outside the docket.

## Surface coverage

| Requested capability | Concrete prototype surface |
| --- | --- |
| Composite synthesis, prioritized recommendations | Every landing screen; score explanation in Briefing / Atlas; reports |
| GSC crawl/index/coverage; finding lifecycle | Findings with severity, URL, task, first/last seen, resolution; Site readiness |
| Clicks, impressions, CTR, position; GA4 | Performance → Search & traffic, period comparison, trend chart, engagement/conversions |
| Keyword research, rank tracking, competitor SERP benchmarking | Performance → Keywords & competitors |
| Backlink audit + list | Performance → Backlinks, inspectable domain / target / age / assessment table |
| Sitemap, PSI + CrUX, on-page health, internal links | Access / Site & answer readiness; separate lab and field values; approved link suggestions |
| Blog drafts | Library / Workbench, manual-request label, preview excerpt, review state |
| AI crawler access, llms.txt / discovery files | Access / Site readiness; robots evidence and limitations |
| Schema validation + generation | Access finding → separate reviewable schema artifact |
| Direct answer optimization | Recommended answer rewrite with source observations |
| Alt-text audit + separate generation | Successful audit, separately lint-failed artifact with blocked approval |
| AI-citation setup suggestions | Access capability row with human-validation requirement |
| Citations in five engines, competitor mentions + discovery | Answers / Atlas matrix, selected-query capture, competitor list and new-competitor notice |
| Competitor battlecards | Competitor list → StudyBridge battlecard with evidence and recommendation |
| Monthly / audit reports | Library → separate document previews |
| Runs and job steps | Activity → completion, partial capture, attempt counts, artifact quality distinction |
| Tier C usage | Activity → source/usage/cost table, $1.8426 total, four decimal places |

## Visual plan

Each direction spends its visual emphasis in a different place. The initial idea of three differently colored card dashboards was rejected in favor of three different spatial structures. No stock imagery, decorative charts, remote fonts or UI component kit.

```text
BRIEFING                    ATLAS                         WORKBENCH
nav | score + synthesis     brand | horizontal journey    rail | score context
    | ranked next moves     compact score + context            | queue | document
    | trend | review list   query × engine | competitors       |       | evidence
                            selected-query evidence           |       | approval
```

- **Briefing:** ink `#182841`, paper `#ffffff`, canvas `#f5f7fb`, indigo `#3c4ec7`, wash `#eef1fd`, green `#17684e`. Bahnschrift display, Segoe UI body, Consolas utility. Signature: a score-and-thesis panel followed by a ranked attention register.
- **Atlas:** ink `#173749`, navy `#153747`, canvas `#eff5f6`, teal `#006b79`, wash `#e4f3f3`, rule `#d1e0e3`. Bahnschrift display, Segoe UI body, Consolas matrix labels. Signature: a query/engine evidence matrix inside a horizontal visibility journey.
- **Workbench:** ink `#2e2d43`, rail `#312e48`, canvas `#f4f2f7`, violet `#71529d`, wash `#eee8f5`, rule `#dfdce7`. Bahnschrift interface headings, Segoe UI controls, Georgia editorial document, Consolas metadata. Signature: an editorial document beside the action docket.

Fonts use system fallbacks; no font downloads. Responsive layouts stack below tablet widths; wide data tables scroll within their panels. Native links/buttons, visible focus, skip link, labels, chart descriptions, non-color status text, reduced-motion support and approval announcements are included.

## Assumptions & limits

- This round uses the explicitly allowed static HTML/CSS/JS deliverable. `@3eo/web` is registered by the existing `apps/*` npm workspace glob; no root manifest or lockfile was changed. Next.js App Router + TypeScript remains the implementation target. No Next.js application, React dependency or production routing is claimed here.
- Future routes map naturally from hashes: `/overview`, `/findings`, `/performance` or `/demand`, `/access`, `/answers`, `/library`, `/library/[artifactId]`, `/reports/[reportId]`, `/activity`. They are alternatives to decide after comparing the IA, not a committed combined sitemap.
- One fixed tenant, edunews.today. All values, copy, snapshots, competitors and costs are fixtures, not live backend results. No assumptions about which backend modules have live credentials are implied by the mock data.
- Snapshot: 30 September 2026. Main trend: 3–30 September vs. prior equal period. Last three GSC days are provisional; observation time is separate from the covered period. The 7-day selector changes search/GA4 metrics and chart, not unrelated findings or citations. The page table explicitly remains a 28-day example.
- Composite formula is illustrative: 40% SEO × 82 + 35% AEO × 71 + 25% GEO × 64 = 73.65 → 74. Baseline 68. A failed check reduces coverage; it is not evidence of success.
- Citation matrix: 5 prompts × 5 engines × 5 observations = 125 planned; 5 missing Grok observations → 120 usable; 32 citations → 26.7%. The overview and detailed matrix use this same cohort and denominator. These sample rates carry no population or causal inference.
- Mentions are separate from citations. Competitor mention totals can overlap because an answer can name several brands. The 18% discovered-competitor mention rate is 22/120 rounded. Capture excerpts and source names are illustrative, not retrieved quotations.
- Three pending-review artifacts, one approved, one lint-failed. Content previews can be excerpts. Approval is temporary in-memory UI behavior, not a database write or publication. No real spend, task execution or downloads.
- Reports read the same conceptual evidence set. Monthly and audit previews emphasize different questions; neither fetches new facts.

## Future fit, without building future scope

- **Server-log-verified crawler checks:** extend the existing Access/site-readiness evidence detail with observation mode, verified visits and time window. Keep robots accessibility distinct from verified crawling.
- **Agent/MCP:** Activity/Automations can gain an access surface that references the same finding, metric and artifact identities. Human review does not define the underlying resource hierarchy.
- **Custom explore/pivot:** Evidence/Performance/Demand can gain saved explorations alongside existing lenses. No custom builder or dummy enabled link exists now.
- Publishing remains visibly coming soon. No login, tenant switcher or billing surface is included.

## Verification & security review

Browser checks: `python apps/web/tests/review_mockups.py` from the repo root (requires Python Playwright and its Chromium). Screenshots are written to `previews/`. The initial acceptance check was run before mockup files existed and failed with `ERR_FILE_NOT_FOUND`.

Verified: **90 route/viewport combinations passed** (15 views × 3 directions × 2 widths, 1440px and 390px). The check also covers direct-file loading, direction navigation, finding lifecycle/search, query selection, date range changes, draft/evidence selection, temporary approval, blocked lint failure, skip-link focus, JavaScript errors and horizontal overflow. No external requests or JavaScript errors were observed. Gallery previews are actual browser captures, not generated illustrations. Desktop and mobile landing screenshots were visually inspected. The optional loopback server returned HTTP 200 for every HTML entry point, README, shared script/style and sampled preview image.

Security review: no database imports, backend endpoints, environment reads, credentials, external network requests, third-party scripts, persistent browser storage or actual publish/spend controls. User-entered search text is escaped before rendering; hash-selected artifact IDs are allowlisted. Preview server serves only local HTML/CSS/JS/PNG and plain-text Markdown under this directory and binds to loopback. This is not a production/authenticated server.

Scope is confined to `apps/web`. No unrelated workspaces or existing user changes were modified. No minor UI-affecting bugs elsewhere were encountered or fixed; no larger backend bugs were discovered during this scoped work.
