# Task 005 — AEO audits (findings-shaped)

Read `apps/web/codex-tasks/REFERENCE.md` first. All five modules in this
round are findings-shaped — reuse the existing findings flow, no new page
shape.

## Scope

Five Tier A audit modules behind "AEO · Answer readiness":

- **AI crawler access** (`ai-crawler-audit`) — findings:
  `crawler_access_blocked`, `empty_csr_shell`, `fetch_failed`.
- **Schema validation** (`schema-validation`) — findings:
  `schema_malformed_json`.
- **AI discovery files** (`ai-discovery-files-audit`) — findings:
  `ai_discovery_file_implausible`, `ai_discovery_file_malformed`,
  `ai_discovery_file_missing`, `fetch_failed`.
- **Image alt-text audit** (`image-alt-audit`) — findings:
  `missing_alt_text`.
- **AI citation setup** (`ai-citation-setup-suggestion`) — findings:
  `ai_citation_setup_suggestion`. Per `MODULE_MAP.md`, this one's "next
  step" destination is `#opportunity/answers`, same family as the GEO
  "AI citation setup" workspace link — note this cross-pillar placement
  rather than silently picking one.

Note `fetch_failed` appears in two different modules
(`ai-crawler-audit`, `ai-discovery-files-audit`) — these are the same
finding_type string from two different `task_id`s, not a collision to
dedupe. Any task-scoped view must filter by `task_id`, not just
`finding_type`, or two modules' findings will bleed into each other's page.

## Confirmed data contract — do not modify

Reuses `findings-data.ts` exactly as-is (`taskId` filtering already
works, same pattern round 003/004 already used):

```ts
fetchFindingsList(db, tenantId, { status?, severity?, taskId: "<one of the 5 task_ids above>" }, limit, offset)
```

Real confirmed production state (2026-10-07, one pilot tenant) —
**this round is not evenly populated, build what's actually there**:

- `ai-crawler-audit`: **zero findings**. Honest empty state.
- `schema-validation`: **zero findings**. Honest empty state.
- `image-alt-audit`: **zero findings**. Honest empty state.
- `ai-citation-setup-suggestion`: **1 finding** (`ai_citation_setup_suggestion`,
  info, open).
- `ai-discovery-files-audit`: **390 findings**, all `ai_discovery_file_missing`,
  all `warning` severity, all open (none resolved) — real sample
  `entity_url`s are per-candidate-file paths like
  `https://edunews.today/llms-full.txt`, `.../llms.html`,
  `.../identity.json`, with `detail: {"message":"AI discovery file is
  missing: /llms-full.txt"}`. **This is the first round where a findings
  list will actually paginate past page 1 at the default 50-row page
  size** — make sure pagination genuinely works here, not just renders a
  page-1-only UI that happens to work because every other round's data was
  small. `fetch_failed` (a real possible finding_type for this module per
  the source) has zero rows right now alongside the 390 — don't assume it
  never appears, just that it hasn't yet.

## Build

- One page per module under `apps/web/src/app/answers/` (five routes —
  use your judgment on exact slugs, explain them), each reusing
  `FindingsListPage` (the shared component rounds 003/004 already built)
  scoped via `taskId` to that module. Don't collapse all five into one
  page — they're five distinct audits a user should be able to act on
  separately, matching the five distinct `MODULE_MAP.md` entries.
- Sidebar: "AEO · Answer readiness" (`answers` in `NAV_GROUPS`) becomes
  real. Five destinations under one sidebar group — use your judgment on
  whether that's a sub-nav, a hub page linking to all five, or five
  flat links, and explain the choice.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.
