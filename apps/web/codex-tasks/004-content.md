# Task 004 — Content & structure workspace (remainder)

Read `apps/web/codex-tasks/REFERENCE.md` first. GA4 analytics (this
workspace's other module) is already done in round 001 — this round is
the rest of "SEO · Content & structure".

## Scope

- **On-page content health** (`on-page-content-health`) — artifact,
  `kind: "content_health_triage"`.
- **Internal link audit** (`internal-linking-audit`) — findings:
  `broken_internal_link`, `unreachable_internal_link`.
- **Internal link remediation** (`internal-linking-remediation`) —
  artifact, `kind: "internal_linking_remediation"`. Per `MODULE_MAP.md`,
  this is the paired Tier B remediation step for the Tier A audit above —
  present them together (e.g. remediation artifacts for a tenant/period
  linked from the audit page, or vice versa), don't build two unrelated
  pages that never reference each other.

## Confirmed data contract — do not modify

Reuses `findings-data.ts` and round 002's `artifacts-data.ts` exactly as
they are — no gap like round 003's psi-cwv dimensions exists here, both
modules are simple `taskId`/`kind` filters:

```ts
fetchFindingsList(db, tenantId, { status?, severity?, taskId: "internal-linking-audit" }, limit, offset)
fetchArtifactsList(db, tenantId, { kind: "content_health_triage" | "internal_linking_remediation", status? }, limit, offset)
fetchArtifactDetail(db, tenantId, artifactId)
```

Real confirmed production state (2026-10-07, one pilot tenant):

- `internal-linking-audit` has **zero findings right now** (neither
  `broken_internal_link` nor `unreachable_internal_link` has fired yet).
- `internal_linking_remediation` has **zero artifacts right now**.
  Both sides of this round's "paired audit/remediation" relationship are
  currently empty — build the honest empty state for both, the same
  spirit as round 002's empty `blog_post_draft` state. Don't invent a
  pairing UI that only makes sense once there's real data to pair; state
  plainly that no audit findings or remediation drafts have been recorded
  yet.
- `content_health_triage` (on-page-content-health) has **1 real row**,
  `status: lint_failed`, `content` non-null (real drafted text, same
  LLM-drafted-text shape as `page_speed_recommendations` from round 003 —
  not structured JSON). Build the real populated case for this one.

## Build

- `apps/web/src/app/content/on-page-health/page.tsx` — the real
  `content_health_triage` artifact(s) via `fetchArtifactsList`/
  `fetchArtifactDetail`. Link into round 002's existing `/studio/[id]`
  for the actual review page rather than rebuilding `ArtifactContent`'s
  text/structured-payload rendering a second time (same reuse pattern
  round 003 used for `page_speed_recommendations` → Studio) — this page's
  job is to be the on-page-health-specific entry point (filtered list,
  workspace framing), not a second artifact renderer.
- `apps/web/src/app/content/internal-links/page.tsx` — `taskId:
  "internal-linking-audit"` findings list (reuse `FindingsListPage` from
  round 003, same as `/technical/gsc-health`/`/technical/sitemap` do) plus
  the `internal_linking_remediation` artifacts for the same workspace,
  again linking into Studio rather than re-rendering. Given both are
  currently empty in production, get the two honest-empty-states right —
  this is the real case you'll see when you verify it, not a hypothetical.
- Sidebar: "SEO · Content & structure" already links to `/ga4-analytics`
  (round 001) — decide whether this round's pages belong as additional
  links in the same group or need their own sub-grouping, and explain the
  choice in the progress report.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
