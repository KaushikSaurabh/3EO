# Task 002 — Content studio core (new shape: artifacts)

Read `apps/web/codex-tasks/REFERENCE.md` first. Read `apps/web/codex-tasks/ROADMAP.md`
for why this round is sequenced before everything else — ten later modules
depend on the generic flow this round builds.

## Scope

Build the first **artifact-review** page shape — parallel to the existing
findings flow (Opportunities/Finding detail) and metrics flow (Analytics
trend pages), but for Tier B content deliverables. Concrete module for this
round: **Blog post drafts** (`blog-post-draft`).

## Confirmed data contract — do not modify

`apps/web/src/lib/artifacts-data.ts` is built and independently verified
against real production data (2026-10-07). Exact exports:

```ts
export interface ArtifactListItem {
  id: string;
  kind: string;
  status: "pending_review" | "lint_failed" | "approved";
  period_start: string;
  period_end: string;
  generated_at: Date;
  approved_at: Date | null;
}
export interface ArtifactListFilters { kind?: string; status?: "pending_review" | "lint_failed" | "approved"; }
export async function fetchArtifactsList(db, tenantId, filters?: ArtifactListFilters, limit = 50, offset = 0): Promise<{ items: ArtifactListItem[]; total: number }>

export interface ArtifactDetail {
  id: string;
  run_id: string;
  kind: string;
  content: string | null;
  storage_ref: string;
  status: "pending_review" | "lint_failed" | "approved";
  attempt_count: number;
  lint_output: string | null;
  period_start: string;
  period_end: string;
  generated_at: Date;
  approved_at: Date | null;
}
export async function fetchArtifactDetail(db, tenantId, artifactId): Promise<ArtifactDetail | null>
```

**Read this carefully — `storage_ref` is not what its name implies for
every kind.** Verified by querying real production rows, not assumed from
the column name or migration comments:

- For LLM-drafted text kinds — confirmed live for
  `page_speed_recommendations`, `content_health_triage`,
  `direct_answer_suggestions`, and by the same `draftWithLintGate` code
  path also true of `blog_post_draft`, `schema_generation`,
  `alt_text_generation`, `competitor_battlecard` — **`content` holds the
  real drafted text**, and `storage_ref` is literally the string
  `"inline"` (not a usable reference, ignore it for these kinds).
- For compiled/structured kinds — confirmed live for `monthly_report`,
  `audit_report`, `backlink_list` — **`content` is `null`, and
  `storage_ref` holds the actual payload as a JSON string** (e.g.
  `backlink_list`'s `storage_ref` parses to `{ target, fetchedAt, items: [...] }`
  with real backlink rows; `monthly_report`'s parses to
  `{ period, previousPeriod, metrics: [...], headline }`). This is real
  inline data, not a path or URL to fetch — `JSON.parse` it.
- `blog_post_draft` has **zero rows in production right now** (checked
  live) — same situation as composite-health's empty health score in
  round 001. Build the honest empty state for `/studio` filtered to this
  kind; don't fake a draft to make the page look populated.
- Production right now (10 total artifacts, one pilot tenant) has:
  2× `audit_report`, 2× `backlink_list`, 1× `content_health_triage`
  (lint_failed), 1× `direct_answer_suggestions` (lint_failed), 2×
  `monthly_report`, 2× `page_speed_recommendations` (lint_failed). No
  artifact is `approved` yet — every one is `pending_review` or
  `lint_failed`. Build the `approved` presentation too (it's a real enum
  value, just not populated yet), but don't claim anything is approved
  that isn't.
- RLS is enabled with the same `tenant_id` policy as every other
  tenant-scoped table — `fetchArtifactsList`/`fetchArtifactDetail` already
  go through `withTenant`; you don't need to and must not query
  `artifacts` directly.

## Build

- `apps/web/src/app/studio/page.tsx` — list of artifacts, filterable by
  `kind`/`status`, reusing the Opportunities list's filter/pagination
  pattern (GET query params, not client state).
- `apps/web/src/app/studio/[id]/page.tsx` — single artifact. Branch on
  which field actually has the data per the contract above: when `content`
  is non-null, render it as real drafted text/markdown; when it's `null`
  (the compiled/structured kinds), `JSON.parse(storage_ref)` and render
  that structured payload readably (a labelled key-value/table
  presentation is fine — reuse `FindingDetail.tsx`'s `DetailValue`-style
  approach if it fits, since this is the same "parsed object, not raw JSON
  dump" problem findings already solved). Show
  `status`/`attempt_count`/`lint_output`/`approved_at` plainly either way.
  No approve mutation in this round — this UI is read/review only until a
  human approval flow is separately authorized; say so explicitly if the
  Signal mockup implies an approve button.
- Sidebar: the "SEO · Content studio" group (`studio` in `NAV_GROUPS`)
  becomes a real link to `/studio`.
- This round's honest-limits list (same spirit as the Finding detail
  round): no content editing, no re-generation, no approval mutation, no
  diff-against-previous-version — the contract has none of those. State
  this plainly rather than stubbing a fake button.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
