# 3EO — SEO / AEO / GEO Ops Tracker

Reusable monthly-ops tracker template for an SEO/AEO/GEO team, built for agency-wide use (not a single-client sheet). This repo also includes one filled example instance with real client data, not a template.

## File

`Worksheet _ AEO_GEO_SEO _ WE-Viral.xlsx` — single sheet (`Sheet1`), 5 workflow phases in row order:

1. Monitor & Audit
2. Research & Strategy
3. Execution (Technical / Content / Off-page & Entity)
4. Deliverables
5. Reporting & Measurement

24 tasks (`TSK-001`…`TSK-024`) + 5 deliverables (`DEL-001`…`DEL-005`), IDs sequential in workflow order — renumber after any add/merge/reorder so IDs stay readable, and rewrite any Notes-column cross-references (`Feeds DEL-00X`, `pair with TSK-00X`) alongside them.

Columns: Task ID, Pillar, Category, Task Name, Application (tool/platform guidance), Assignee, Scope/Target, Frequency, Priority, Status, Target Date (cadence marker, not a calendar date — this is a recurring template), Notes, Remarks/Progress (team fills in), URL. Each Task Name carries a hover comment with a plain-language glossary of the task.

Live stats at `B4:D4` (total tasks / completed / completion %) via `COUNTIF` — recalculates automatically as `Status` is updated.

## Known caveats

- **Assignee split** (Taha: Technical/Audit/Reporting; Suraj: Content/Off-page/GEO) is a reasoned default, not confirmed by Johnny — revisit if corrected.
- Google Sheets migration was attempted and is blocked on completing Google OAuth consent for `himanshu@we-viral.com` — see memory `google_workspace_mcp.md` / `we_viral_seo_ops_tracker_project.md` for the resume step.

## Editing

Uses openpyxl. Two known library gotchas when scripting edits — see memory `feedback_openpyxl_comment_gotchas.md`:
1. `Comment(width=, height=)` is silently dropped on a load→save round-trip unless the Comment object is freshly constructed in the same script that saves — always re-run a VML post-patch (regex-replace `width:144px;height:79px`) after any save to guarantee comment box size.
2. Any cross-reference rewrite (e.g. renumbering IDs) must skip the ID column itself in the sweep, or the same regex will re-map an already-new ID through the dictionary a second time.

Close Excel before running any save (`tasklist //FI "IMAGENAME eq EXCEL.EXE"` first — a locked file raises `PermissionError`).
