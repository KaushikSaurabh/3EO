# Routes, components, and data ownership

All current URLs use `http://127.0.0.1:4310/` plus the hash below. Proposed paths are a future App Router structure, not routes that exist today. `B` means `/organizations/[organizationId]/brands/[brandId]`; `O` means `/organizations/[organizationId]`.

| Current route | Proposed path | Implementation owner now | Read / mutation boundary for future wiring |
| --- | --- | --- | --- |
| `#overview` | `B/overview` | `workspace.js` overview; `signal.js` charts | Brand metrics, reports, prioritized findings; dated score |
| `#group/{technical,search,content,backlinks,answers,ai,studio,reports}` | `B/workspaces/[group]` | `navigation.js` taxonomy/hubs | Brand aggregates and module destinations |
| `#modules`, `#module/[uiId]` | `B/modules`, `B/modules/[uiId]` | `module-data.js`, `module-views.js`, `workspace.js` | Catalog is shared; results/runs/exports/config are brand scoped. Translate UI ID through module map |
| `#search`, `#readiness`, `#visibility` | `B/search`, `B/readiness`, `B/visibility` | `signal.js` | Metrics by period, dimension and engine; source freshness and sample counts |
| `#work`, `#opportunities` | `B/work`, `B/findings` | `navigation.js`, `workspace.js`, `signal.js` | Open/recurring/resolved findings + reviewable artifacts |
| `#finding`, `#evidence`, `#fix`, `#impact` | `B/findings/[findingId]/[stage]` | `signal.js`, decorated by `workspace.js` | Fixture indexing case; real IDs must be tenant checked. Evidence links, draft, approval, implementation, recheck remain distinct |
| `#opportunity/[case]` | `B/findings/[findingId]` | `workspace.js` | Secondary evidence/fix flows; case strings are fixture names, not database IDs |
| `#content/{blog,answer,schema,alt}` | `B/artifacts/[artifactId]` | `workspace.js` | Versioned content, lint/review state; save invalidates approval; explicit approval, download |
| `#reports`, `#group/reports` | `B/reports` | `signal.js`, `navigation.js` | Audit/monthly report artifacts; fixed report period independent of analysis filters |
| `#automation` | `B/activity` | `signal.js` | Runs/job_run_steps, task schedules, usage_ledger; registration alone is not scheduling |
| `#settings`, `#settings/brand` | `B/settings` | `tenancy.js` brandSettings | Brand identity, separate site/GSC/GA4 identifiers, source status, automation permissions, limits |
| `#settings/organization` | `O/settings` | `tenancy.js` orgSettings | Organization identity, owned brand list |
| `#settings/people` | `O/people` | `tenancy.js` peopleSettings/editMember | Membership role, brand assignments, staged invitations |
| `#settings/personal` | `/account/preferences` | `tenancy.js` personalSettings | User profile, timezone, notifications; not tenant settings |
| `#onboarding` | `O/brands/new` | `tenancy.js` onboarding | Resumable brand draft → reviewed brand creation → source/readiness jobs |
| `#onboarding/organization` | `/onboarding/organization` | `tenancy.js` onboarding | Owner + organization + first brand; current owner is fixed in mockup |

Brand switcher lives in the left header, groups brands by organization, updates visible context, and reloads the local runtime to clear view-local module state. The pilot review state remains separate from the scope/settings model. Newly created brands render an empty state on every data route, including direct links; command search is unavailable there. This is fixture isolation, not security enforcement.

## Suggested React boundaries

- Server layout: `OrganizationContext` / authorized `BrandContext`; client shell: `BrandSwitcher`, `CapabilityNavigation`, `CommandSearch`.
- `ReportingPeriodControl` (`preferences.js`) drives chart query windows and exports. Preserve preset/custom/compare validation. Fixture comparison is search-only; never silently invent unavailable historical data in production.
- `TrendChart` (`signal.js`, local D3 shape/path) retains pointer and arrow-key inspection, legends, axes, labels and source notes.
- `ModuleWorkspace` has six genuine layout families: monitoring, analytics, research, drafting, competitive, report. Keep domain-specific content in adapters.
- `FindingJourney` retains originating route and stage. `ArtifactEditor` has type-specific validation and a versioned review state. `ImpactView` displays measured observations separately from hypothetical gains.
- `BrandSettings`, `OrganizationSettings`, `PeopleAccess`, `PersonalPreferences`, `BrandSetupWizard` share restrained forms and scoped save feedback.

The UI's data categories correspond to existing `findings`, `metrics`, `artifacts`, `runs`/`job_run_steps`, `tasks`, `tenants`, and `usage_ledger`. Query exact schemas before selecting fields. Do not turn the fixture object's shape into a migration.

## Linking rules

Keep organization and brand IDs in future URLs and query/cache keys. Resolve permissions on every server read, export, mutation, and job launch. Flush or partition client caches on switching. A finding's evidence, artifact and run IDs must belong to the same authorized brand. Use stable IDs, not editable brand names or domains, as keys. Review state belongs to artifact version + tenant, never global user preferences.

Retain a conceptual home for stronger verified crawler logs under AEO → AI crawler access. Future Explore belongs alongside analysis utilities; future MCP consumes the same authorized data services as the UI. Neither is implemented in this handoff.
