import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { PAID_DATA_LIVE } from "./activity-data";

type Trx = Parameters<Parameters<typeof withTenant>[2]>[0];
// Checks whose figures come from a paid source that is not live yet: everything they record is sample data.
async function sampleChecks(trx: Trx, taskIds: string[]): Promise<Set<string>> {
  if (PAID_DATA_LIVE || !taskIds.length) return new Set();
  const rows = await trx.selectFrom("tasks").select("task_id").where("tier", "=", "C").where("task_id", "in", taskIds).execute();
  return new Set(rows.map((row) => row.task_id));
}

export interface FindingListItem {
  id: string;
  task_id: string;
  finding_type: string;
  severity: string;
  entity_url: string | null;
  first_seen_at: Date;
  last_seen_at: Date;
  resolved_at: Date | null;
  /** Recorded by a check that runs on sample data. */
  sample?: boolean;
}

export interface FindingListFilters {
  status?: "open" | "resolved" | "all";
  severity?: string;
  taskId?: string;
  findingType?: string;
  /** Kinds of stored record that are not something to act on (the Work queue leaves them out). */
  excludeTypes?: readonly string[];
}

export interface WorkQueueGroup {
  type: string; taskId: string; area: string; count: number; urgent: boolean; urgentCount: number;
  /** Every record of this kind is informational: an idea to act on, not a fault. */
  idea: boolean;
  newThisWeek: number;
  sample: boolean;
  /** Up to three of the affected addresses, most recently seen first. */
  pages: string[];
}
export interface WorkQueueSummary { groups: WorkQueueGroup[]; resolvedLast30Days: number }

// What is open, one row per kind, for the Work queue's summary. Select-only.
// `taskIds` narrows it to the results of particular checks (a check's own page); omitted, it covers every check.
export async function fetchWorkQueueSummary(db: Kysely<Database>, tenantId: string, excludeTypes: readonly string[], taskIds?: readonly string[]): Promise<WorkQueueSummary> {
  if (taskIds && taskIds.length === 0) return { groups: [], resolvedLast30Days: 0 };
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx.selectFrom("findings as f").leftJoin("tasks as t", "t.task_id", "f.task_id")
      .$if(!!taskIds, (q) => q.where("f.task_id", "in", [...taskIds!]))
      .select(["f.finding_type", "f.task_id", "t.pillar", "t.tier"])
      .select([
        sql<string>`count(*)`.as("n"),
        sql<boolean>`bool_or(f.severity in ('critical', 'error'))`.as("urgent"),
        sql<string>`count(*) filter (where f.severity in ('critical', 'error'))`.as("urgent_n"),
        sql<boolean>`bool_and(f.severity = 'info')`.as("idea"),
        sql<string>`count(*) filter (where f.first_seen_at > now() - interval '7 days')`.as("new_week"),
        sql<string[] | null>`(array_agg(f.entity_url order by f.last_seen_at desc) filter (where f.entity_url is not null))[1:3]`.as("pages"),
      ])
      .where("f.tenant_id", "=", tenantId).where("f.resolved_at", "is", null).where("f.finding_type", "not in", [...excludeTypes])
      .groupBy(["f.finding_type", "f.task_id", "t.pillar", "t.tier"]).execute();
    const resolved = await trx.selectFrom("findings").select(sql<string>`count(*)`.as("n"))
      .$if(!!taskIds, (q) => q.where("task_id", "in", [...taskIds!]))
      .where("tenant_id", "=", tenantId).where("finding_type", "not in", [...excludeTypes]).where(sql<boolean>`resolved_at > now() - interval '30 days'`).executeTakeFirst();
    return {
      groups: rows.map((row) => ({ type: row.finding_type, taskId: row.task_id, area: row.pillar ?? "", count: Number(row.n), urgent: row.urgent === true, urgentCount: Number(row.urgent_n), idea: row.idea === true, newThisWeek: Number(row.new_week), sample: row.tier === "C" && !PAID_DATA_LIVE, pages: row.pages ?? [] }))
        .sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.count - a.count || a.type.localeCompare(b.type)),
      resolvedLast30Days: Number(resolved?.n ?? 0),
    };
  });
}

// Opportunities / Work queue list - B/findings per SCREEN_MAP.md. Pagination
// is cursor-free (offset) at pilot scale (one tenant, low row counts); revisit
// if a real multi-client org ever needs it (Phase 2).
export async function fetchFindingsList(
  db: Kysely<Database>,
  tenantId: string,
  filters: FindingListFilters = {},
  limit = 50,
  offset = 0
): Promise<{ items: FindingListItem[]; total: number }> {
  return withTenant(db, tenantId, async (trx) => {
    let query = trx.selectFrom("findings").where("tenant_id", "=", tenantId);

    if (filters.status === "open") query = query.where("resolved_at", "is", null);
    else if (filters.status === "resolved") query = query.where("resolved_at", "is not", null);
    // "all" or unset: no filter.

    if (filters.severity) query = query.where("severity", "=", filters.severity);
    if (filters.taskId) query = query.where("task_id", "=", filters.taskId);
    if (filters.findingType) query = query.where("finding_type", "=", filters.findingType);
    if (filters.excludeTypes?.length) query = query.where("finding_type", "not in", [...filters.excludeTypes]);

    const countRow = await query.select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst();
    const total = Number(countRow?.n ?? 0);

    // `id` is a secondary tiebreaker, not a meaningful sort - it exists only
    // to make OFFSET/LIMIT deterministic. Verified live 2026-10-07: a single
    // run can write dozens of findings with the identical last_seen_at
    // (ai-discovery-files-audit wrote 390 rows across only 27 distinct
    // timestamps), and ORDER BY last_seen_at alone let Postgres return tied
    // rows in a different relative order between the count/page queries -
    // reproduced as 5 duplicated/skipped IDs across adjacent pages.
    const items = await query
      .select(["id", "task_id", "finding_type", "severity", "entity_url", "first_seen_at", "last_seen_at", "resolved_at"])
      .orderBy("last_seen_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .offset(offset)
      .execute();

    const sample = await sampleChecks(trx, Array.from(new Set(items.map((item) => item.task_id))));
    return { items: items.map((item) => ({ ...item, sample: sample.has(item.task_id) })), total };
  });
}

export interface SeverityCount {
  severity: string;
  count: number;
}

// Round 012's "monitor" shape history rail needs something real for the
// many findings-only tasks that have no correlated metric_key (verified
// in round 005: gsc-technical-health, sitemap-review, ai-crawler-audit,
// schema-validation, ai-discovery-files-audit, image-alt-audit have zero
// metrics rows). A real severity breakdown, scoped the same way the main
// list is (status/taskId) but NOT narrowed by the selected severity
// filter, is honest real data instead of a fabricated trend - and it's a
// genuine aggregate query, not a slice of one paginated page's 50 rows.
export async function fetchFindingsSeverityBreakdown(
  db: Kysely<Database>,
  tenantId: string,
  filters: Pick<FindingListFilters, "status" | "taskId"> = {}
): Promise<SeverityCount[]> {
  return withTenant(db, tenantId, async (trx) => {
    let query = trx.selectFrom("findings").where("tenant_id", "=", tenantId);
    if (filters.status === "open") query = query.where("resolved_at", "is", null);
    else if (filters.status === "resolved") query = query.where("resolved_at", "is not", null);
    if (filters.taskId) query = query.where("task_id", "=", filters.taskId);

    const rows = await query
      .select("severity")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .groupBy("severity")
      .orderBy("n", "desc")
      .execute();
    return rows.map((row) => ({ severity: row.severity, count: Number(row.n) }));
  });
}

export interface FindingDetail {
  id: string;
  task_id: string;
  run_id: string;
  finding_type: string;
  severity: string;
  entity_url: string | null;
  detail: Record<string, unknown>;
  first_seen_at: Date;
  last_seen_at: Date;
  resolved_at: Date | null;
  sample?: boolean;
}

// Evidence step per SCREEN_MAP.md ("B/findings/[findingId]/[stage]") - this
// fetches the finding row itself only. Draft/artifact evidence is a
// SEPARATE fetch (fetchArtifactsForRun below) since not every finding has
// an associated artifact, and the UI must distinguish "no artifact exists"
// from "artifact failed to load" - never silently merge the two states.
export async function fetchFindingDetail(db: Kysely<Database>, tenantId: string, findingId: string): Promise<FindingDetail | null> {
  return withTenant(db, tenantId, async (trx) => {
    const row = await trx
      .selectFrom("findings")
      .selectAll()
      .where("tenant_id", "=", tenantId)
      .where("id", "=", findingId)
      .executeTakeFirst();
    if (!row) return null;
    return {
      ...row,
      detail: typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail,
      sample: (await sampleChecks(trx, [row.task_id])).has(row.task_id),
    } as FindingDetail;
  });
}

export interface ArtifactSummary {
  id: string;
  kind: string;
  status: "pending_review" | "lint_failed" | "approved";
  generated_at: Date;
  approved_at: Date | null;
}

// Fix-plan evidence: artifacts generated by the SAME run that produced a
// finding, if any (Tier B drafts are task-level, not finding-level - a
// finding and its remediation artifact are linked by sharing a run_id, not
// a direct FK, matching how the schema itself models this relationship).
export async function fetchArtifactsForRun(db: Kysely<Database>, tenantId: string, runId: string): Promise<ArtifactSummary[]> {
  return withTenant(db, tenantId, (trx) =>
    trx
      .selectFrom("artifacts")
      .select(["id", "kind", "status", "generated_at", "approved_at"])
      .where("tenant_id", "=", tenantId)
      .where("run_id", "=", runId)
      .orderBy("generated_at", "desc")
      .execute()
  );
}
