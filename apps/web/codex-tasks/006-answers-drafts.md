# Task 006 — AEO drafts (artifact-shaped)

Read `apps/web/codex-tasks/REFERENCE.md` first. All three modules reuse
round 002's artifact-review flow — no new page shape.

## Scope

Three Tier B generation modules, each paired with an AEO audit from round
005:

- **Schema generation** (`schema-generation`) — artifact,
  `kind: "schema_json"`. Paired with Schema validation (005).
- **Alt-text generation** (`alt-text-generation`) — artifact,
  `kind: "image_alt_text"`. Paired with Image alt-text audit (005).
- **Direct-answer optimization** (`direct-answer-optimization`) —
  artifact, `kind: "direct_answer_suggestions"`. Paired with AI discovery
  files / crawler access audits (005) per the content-strategy intent in
  `MODULE_MAP.md`.

## Confirmed data contract — do not modify

Reuses round 002's `artifacts-data.ts` exactly as-is, filtered by `kind`:

```ts
fetchArtifactsList(db, tenantId, { kind: "schema_json" | "image_alt_text" | "direct_answer_suggestions", status? }, limit, offset)
fetchArtifactDetail(db, tenantId, artifactId)
```

Real confirmed production state (2026-10-07, one pilot tenant):

- `schema_json` (Schema generation): **zero rows**. Honest empty state —
  same as round 004's internal-linking-remediation.
- `image_alt_text` (Alt-text generation): **zero rows**. Honest empty
  state.
- `direct_answer_suggestions` (Direct-answer optimization): **1 real
  row**, `status: lint_failed`, `content` non-null — real drafted text
  (1975 chars, 3 attempts), `storage_ref: "inline"`. Same plain-text shape
  as `page_speed_recommendations`/`content_health_triage`, **not**
  structured JSON — don't build a JSON/`<pre>` renderer for this one, the
  existing round 002 text-rendering path already fits it exactly. (This
  contradicts the task doc's own earlier guess about `schema_json` being
  JSON-shaped content — that guess was about `schema_json` specifically,
  which has no real rows to check yet; don't assume the same applies to
  `direct_answer_suggestions`, which is confirmed text.)

## Build

- Three pages (or three tabs/sections of one "AEO drafts" page — your
  call, explain it) presenting each `kind`'s artifacts, reusing round
  002's `WorkspaceArtifacts` component (the shared pattern round 004
  already built for `content_health_triage`/`internal_linking_remediation`)
  and linking into `/studio/[id]` for the actual review page rather than
  rebuilding content rendering a third time.
- Link each draft page from its paired audit page (005) and vice versa,
  same cross-referencing principle as round 004's audit/remediation pair.
- Sidebar: these sit within "AEO · Answer readiness" alongside round 005's
  audits — use your judgment on hub vs. flat links, explain it.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
