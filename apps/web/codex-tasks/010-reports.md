# Task 010 — Reports

Read `apps/web/codex-tasks/REFERENCE.md` first. Last round in the current
roadmap (`apps/web/codex-tasks/ROADMAP.md`). Reuses round 002's artifacts
flow — no new page shape, but a different presentation intent (compiled,
mostly read-only deliverables rather than drafts awaiting approval).

## Scope

- **Monthly report** (`monthly-report`) — artifact, `kind: "monthly_report"`.
- **Audit report** (`audit-report`) — artifact, `kind: "audit_report"`.

## Confirmed data contract — do not modify

Reuses round 002's `artifacts-data.ts` exactly as-is, filtered by `kind`:

```ts
fetchArtifactsList(db, tenantId, { kind: "monthly_report" | "audit_report", status? }, limit, offset)
fetchArtifactDetail(db, tenantId, artifactId)
```

Real confirmed production state (2026-10-07, one pilot tenant):

- **4 real rows total**: 2 `monthly_report` (Aug period, Sep period), 2
  `audit_report` (Aug period, Sep period). All 4 are `status:
  pending_review`. `content` is null for all four (confirmed
  compiled/structured kind, same as `backlink_list`) — the real payload is
  JSON in `storage_ref`, already handled correctly by round 002's existing
  `ArtifactContent`/`artifactPayload` (`content === null` →
  `JSON.parse(storage_ref)`). Nothing new needed there.
- **`status` genuinely never leaves `pending_review` for these two kinds
  across both recorded periods** — confirmed, not assumed. Also confirmed:
  **zero artifacts of ANY kind have ever been approved in this entire
  pilot** (checked across all 10 kinds, not just these two) — "approved"
  is a real reachable enum value, just never actually hit yet anywhere in
  production. Present the real pending_review state honestly; don't
  imply these reports specifically are somehow different from every other
  artifact in that regard.
- **Real size growth you'll actually see**: the Aug `audit_report` is
  tiny (335 chars — barely any findings existed in production that
  early), but the **Sep `audit_report` is 37,158 characters** of real
  JSON (the full findings-by-severity/by-first-seen breakdown, now that
  472 real findings exist). `monthly_report` stays small by comparison
  (211 → 1,802 chars). Build the page to handle both the tiny Aug reports
  and the genuinely large Sep audit report without it becoming an
  unreadable wall — this is a real case to design for, not a
  hypothetical "might be large" concern.

## Build

- `apps/web/src/app/reports/page.tsx` — both report kinds via
  `WorkspaceArtifacts` (the shared component rounds 004/006/007/009
  already built), listed by `period_start`/`period_end`/`generated_at`,
  linking into `/studio/[id]` for the actual content — don't build a
  second JSON renderer, round 002's already handles the real large-payload
  case correctly (it's the same `ArtifactContent` component that's already
  rendering `backlink_list`'s and `monthly_report`'s JSON today). This
  round's own page is the Reports-specific entry point/framing, not a new
  content renderer.
- Sidebar: "Reports" (`reports` in `NAV_GROUPS`) becomes real, linking to
  `/reports`.

## Verify and report

Per `REFERENCE.md`: real `npm run build` output pasted, no dev server,
update `CLAUDE_PROGRESS.md`, stop after this task.

This is the last round in the current roadmap — after this, all 28
`SCREEN_MAP.md` entries are implemented. Note in `CLAUDE_PROGRESS.md`
whether anything surfaced during these ten rounds suggests a 29th
"next" module (e.g. a settings/people screen, now that the
Organization/Brand/People schema exists per `CLAUDE_HANDOFF.md`) without
starting it.
