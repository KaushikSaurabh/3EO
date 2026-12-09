import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

export interface ArtifactListItem {
  id: string;
  kind: string;
  status: "pending_review" | "lint_failed" | "approved";
  period_start: string;
  period_end: string;
  generated_at: Date;
  approved_at: Date | null;
}

import { FIGURE_KINDS, isReference } from "./artifact-kinds";

export interface ArtifactListFilters {
  kind?: string;
  status?: "pending_review" | "lint_failed" | "approved" | "reference";
}

// Studio list - B/artifacts (no dedicated SCREEN_MAP.md row yet; parallels
// fetchFindingsList's shape). Offset pagination, same pilot-scale reasoning
// as findings-data.ts: one tenant, low row counts, revisit if that changes.
export async function fetchArtifactsList(
  db: Kysely<Database>,
  tenantId: string,
  filters: ArtifactListFilters = {},
  limit = 50,
  offset = 0
): Promise<{ items: ArtifactListItem[]; total: number }> {
  return withTenant(db, tenantId, async (trx) => {
    let query = trx.selectFrom("artifacts").where("tenant_id", "=", tenantId);

    if (filters.kind) query = query.where("kind", "=", filters.kind);
    if (filters.status === "reference") query = query.where("status", "=", "pending_review").where("kind", "in", [...FIGURE_KINDS]);
    else if (filters.status === "pending_review") query = query.where("status", "=", "pending_review").where("kind", "not in", [...FIGURE_KINDS]);
    else if (filters.status) query = query.where("status", "=", filters.status);

    const countRow = await query.select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst();
    const total = Number(countRow?.n ?? 0);

    const items = await query
      .select(["id", "kind", "status", "period_start", "period_end", "generated_at", "approved_at"])
      .orderBy("generated_at", "desc")
      .limit(limit)
      .offset(offset)
      .execute();

    return { items, total };
  });
}

export interface ArtifactStatusCount {
  status: "pending_review" | "lint_failed" | "approved" | "reference";
  count: number;
}

// Round 015's "drafting/report" shape rail needs something real for
// artifact-list pages (WorkspaceArtifacts), same reasoning as round 012's
// fetchFindingsSeverityBreakdown: a genuine aggregate scoped the same way
// the list is (kind), not a slice of one paginated page's rows.
export async function fetchArtifactsStatusBreakdown(
  db: Kysely<Database>,
  tenantId: string,
  filters: Pick<ArtifactListFilters, "kind"> = {}
): Promise<ArtifactStatusCount[]> {
  return withTenant(db, tenantId, async (trx) => {
    let query = trx.selectFrom("artifacts").where("tenant_id", "=", tenantId);
    if (filters.kind) query = query.where("kind", "=", filters.kind);

    const rows = await query
      .select(["status", "kind"])
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .groupBy(["status", "kind"])
      .execute();
    const counts = new Map<ArtifactStatusCount["status"], number>();
    for (const row of rows) {
      const status = isReference(row.kind, row.status) ? "reference" : row.status;
      counts.set(status, (counts.get(status) ?? 0) + Number(row.n));
    }
    return [...counts].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);
  });
}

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
  // Email of the person who approved it; null when approved before sign-in existed (or not approved).
  approved_by_email: string | null;
}

// Studio detail - B/artifacts/[artifactId]. Verified against real
// production rows (2026-10-07), not assumed from the column name:
// storage_ref is NOT a pointer to external storage for every kind.
//   - LLM-drafted text kinds (page_speed_recommendations,
//     content_health_triage, direct_answer_suggestions, and by the same
//     draftWithLintGate code path blog_post_draft, schema_generation,
//     alt_text_generation, competitor_battlecard): content holds the real
//     text, storage_ref is literally the string "inline".
//   - Compiled/structured kinds (monthly_report, audit_report,
//     backlink_list): content is NULL, and storage_ref holds the actual
//     payload as a JSON string (needs JSON.parse, not a URL/path to fetch).
// content/lint_output are genuinely nullable columns
// (packages/db/src/types.ts) - a null content is a real recorded state for
// the structured kinds above, never a fabrication.
export async function fetchArtifactDetail(db: Kysely<Database>, tenantId: string, artifactId: string): Promise<ArtifactDetail | null> {
  return withTenant(db, tenantId, async (trx) => {
    const row = await trx
      .selectFrom("artifacts as a")
      .leftJoin("users as u", "u.id", "a.approved_by")
      .select(["a.id", "a.run_id", "a.kind", "a.content", "a.storage_ref", "a.status", "a.attempt_count", "a.lint_output", "a.period_start", "a.period_end", "a.generated_at", "a.approved_at", "u.email as approved_by_email"])
      .where("a.tenant_id", "=", tenantId)
      .where("a.id", "=", artifactId)
      .executeTakeFirst();
    return row ?? null;
  });
}
