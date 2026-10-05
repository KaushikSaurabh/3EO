# Signal → Claude implementation handoff

The requested mockup work is complete: scoped settings, organization/brand switching, and resumable onboarding are implemented and browser-tested. This is a static prototype, not a wired multi-tenant application. No backend, authentication, deployment, or real tenant data was changed.

## Start here

- Run from the repository root: `npm run dev:signal --workspace=@3eo/web`.
- [Overview](http://127.0.0.1:4310/#overview) · [Brand settings](http://127.0.0.1:4310/#settings/brand) · [Organization](http://127.0.0.1:4310/#settings/organization) · [People](http://127.0.0.1:4310/#settings/people) · [Personal](http://127.0.0.1:4310/#settings/personal).
- [Add a brand](http://127.0.0.1:4310/#onboarding) · [Create an organization](http://127.0.0.1:4310/#onboarding/organization).
- Read [screen and route contracts](SCREEN_MAP.md), [scope and onboarding contracts](TENANCY_ONBOARDING.md), then [module/task mapping](MODULE_MAP.md). The same mapping is available as [JSON](module-map.json).
- Screenshots: [brand settings](../verification/settings-brand-desktop.png), [people](../verification/settings-people-desktop.png), [onboarding](../verification/onboarding-brand-desktop.png), [mobile onboarding](../verification/onboarding-brand-mobile.png), [source failure](../verification/onboarding-source-failure-desktop.png), [empty brand](../verification/new-brand-overview-desktop.png).

## Preserve these decisions

Organization owns brands and team access. Brand owns sources, observations, reviews, reports, and API limits. Personal preferences follow the person across organizations. The visible scope appears above each settings page and in the brand switcher.

The expansive navigation has eight capability groups explicitly naming SEO/AEO/GEO, plus Overview, Work queue, All modules, Activity, and Settings. Audit/generation pairs stay together. Keep this classification, the quieter underline navigation, reports-first Overview, real interactive charts, and finding → evidence → fix → implementation → measured-impact journey. Do not replace these with an undifferentiated module grid or repeated metric cards.

Onboarding creates a brand, checks source configuration, sets operating rules, reviews the scope, and establishes readiness. New brands have no fabricated score, findings, or inherited EduNews data. Google access failures remain failures. Content approval is not publication, implementation, resolution, or proof of increased citations.

## Implementation boundaries

1. Read root `AGENTS.md`, `PRD.md`, and `BUILD_PLAN.md` before implementation. Ignore the older design directions; Signal is the design reference.
2. Target Next.js App Router + TypeScript in `apps/web`. The current HTML scripts describe interactions; they are not a React architecture to copy verbatim. Suggested routes and component boundaries are in SCREEN_MAP.
3. **Assumption to validate:** one brand corresponds to one existing `tenants` row. Organization is the parent access boundary, not a replacement `tenant_id`. Organization/user/membership persistence is proposed; this pass did not inspect or migrate that schema.
4. Resolve membership and authorized brand server-side before any operation. Use the db package and the established `withTenant` read pattern in [apps/status/src/data.ts](../../../status/src/data.ts). Never trust a URL, session-storage brand ID, or hidden control as authorization. Task steps already receive scoped `ctx.db`; never nest `withTenant` inside their `run()`.
5. Task IDs were verified against [runner registration](../../../runner/src/registry.ts) and each task declaration. UI fixture fields, score formulas, tier labels, metric keys, artifact payloads, and schedules are **not** validated data contracts. Build typed adapters from the actual schema/task outputs. Do not create backend tasks for UI-only views.
6. Keep public website URL separate from GSC property ID. Production Google access uses a service account. No OAuth flow or browser credential fields are implied by this prototype.
7. Treat draft save/approval, invitation delivery, membership changes, and paid-task enablement as authorized, audited server mutations when implementing. Budgets in the mockup are saved preferences only; they enforce no spending limit.

## Verification and known limits

`npm run test:signal --workspace=@3eo/web` runs eight browser suites. The tenancy suite also passes against `http://127.0.0.1:4310/`. `python apps/web/signal/tests/capture_tenancy.py` captures twenty current settings/setup screens. `node apps/web/signal/handoff/build-map.mjs` regenerates and checks the task map without executing backend code.

No known failing check remains in this scope. No unrelated backend bug was fixed or left pending. Intentional limits: all source checks, invites, runs, approvals, and limits are local simulations; one current owner identity; one resumable setup draft; session-only persistence; no role enforcement or live notifications. New brands remain empty. Four dedicated editable artifact fixtures exist; page-speed recommendations currently have a generic speed finding/fix journey and need a real artifact adapter/editor during wiring. No Explore builder, MCP implementation, server-log crawler verification, login, or billing was added.

## Paste into Claude

> Continue from `apps/web/signal/handoff/CLAUDE_HANDOFF.md`. Read its linked screen, scope, onboarding, and task maps and root project instructions. Open the Signal preview before changing UI. Preserve its information architecture and interactions. First reconcile the proposed organization → brand → tenant model with the actual schema, and verify real metric/artifact payloads. Use the existing service-account and tenant-scoped data patterns. Report any mapping mismatch before adding new backend concepts. Implement only the next scope I authorize; this handoff itself does not authorize deployment, real invitations, paid calls, or production writes.

## Files changed in the scope/onboarding pass

All paths below are under `C:/Users/iamsk/Desktop/Gemini/ClaudeCode/3EO/`:

| Added | Purpose |
| --- | --- |
| `apps/web/signal/tenancy.js` | Scoped settings, switcher, setup state and empty brand views |
| `apps/web/signal/tenancy.css` | Settings/setup/switcher presentation and responsive layout |
| `apps/web/signal/tests/test_tenancy.py` | Scope and onboarding browser acceptance |
| `apps/web/signal/tests/capture_tenancy.py` | Twenty live-preview screenshot captures |
| `apps/web/signal/handoff/CLAUDE_HANDOFF.md` | This entry point |
| `apps/web/signal/handoff/SCREEN_MAP.md` | Current routes → proposed App Router/components/data |
| `apps/web/signal/handoff/TENANCY_ONBOARDING.md` | Ownership, roles, state transitions, acceptance |
| `apps/web/signal/handoff/build-map.mjs` | Read-only catalog/task mapping generator |
| `apps/web/signal/handoff/MODULE_MAP.md` | Linked generated task mapping |
| `apps/web/signal/handoff/module-map.json` | Machine-readable generated mapping |

Modified: `apps/web/package.json`; `apps/web/signal/{index.html,serve.mjs,signal.js,navigation.js,preferences.js,README.md}`; `apps/web/signal/tests/test_refinements.py`. Screenshots were added under `apps/web/signal/verification/`; exact filenames are enumerated by `capture_tenancy.py`. Earlier changes already present in the worktree are retained.

## Subsequent palette and period refinement

Use `palette.css` as the final colour/control reference: warm white `#FAF9F6`, ink `#182333`, cobalt `#3157D5`; SEO blue, AEO violet, GEO teal. It loads after all earlier CSS. The earlier green action palette is superseded.

`preferences.js` now supplies 7-day, 28-day, named previous month/quarter, and year-to-date periods in an anchored date panel. Sample clock: 1 October 2026. `periodStart`/`periodEnd` retain calendar intent; `range`/`end` clip to available September fixtures. Longer periods must display partial coverage, and comparison is unavailable for them. Production should fetch the true period with an organization/brand timezone, never substitute illustrative history.

`signal.js` centralizes outside-click/Escape dismissal and retains form drafts without submitting them. Cancel/Apply/Save closes normally and clears the cached dialog draft. `navigation.js` handles outside dismissal of the mobile drawer. Follow `tests/test_palette_periods.py` for acceptance, including role-edit drafts and empty-brand context. Native select/date menus retain browser behavior.
