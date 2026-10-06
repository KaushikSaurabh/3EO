import type { Kysely } from "kysely";
// Deep import, not the "@3eo/db" barrel - see src/lib/db.ts's comment.
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

export interface OverviewData {
  tenant: { id: string; name: string } | null;
  latestRun: { status: string; started_at: Date; finished_at: Date | null } | null;
  openFindingsBySeverity: Array<{ severity: string; count: number }>;
  healthScore: { value: string; period_date: string } | null;
}

// Phase 1, single-tenant scope (no org/brand switcher yet - that's Phase 2,
// see UI_PRODUCTIZATION_PLAN.md section 3). Takes the first tenant exactly
// like apps/status's own fallback does at pilot scale (one real tenant);
// revisit once a real brand switcher exists.
export async function fetchOverviewData(db: Kysely<Database>): Promise<OverviewData> {
  const tenants = await db.selectFrom("tenants").select(["id", "name"]).orderBy("created_at", "asc").limit(1).execute();
  const tenant = tenants[0] ?? null;

  if (!tenant) {
    return { tenant: null, latestRun: null, openFindingsBySeverity: [], healthScore: null };
  }

  return withTenant(db, tenant.id, async (trx) => {
    const latestRun = await trx
      .selectFrom("runs")
      .select(["status", "started_at", "finished_at"])
      .orderBy("started_at", "desc")
      .limit(1)
      .executeTakeFirst();

    const openFindingsBySeverity = await trx
      .selectFrom("findings")
      .select(["severity"])
      .select((eb) => eb.fn.countAll<number>().as("count"))
      .where("resolved_at", "is", null)
      .groupBy("severity")
      .execute();

    // "health_score_overall", not "..._composite" - verified against
    // packages/tasks/src/health-score/index.ts's real metricKey values
    // rather than guessed; it also writes per-pillar "health_score_seo" /
    // "_aeo" / "_geo" keys, not read here yet.
    const healthScore = await trx
      .selectFrom("metrics")
      .select(["value", "period_date"])
      .where("metric_key", "=", "health_score_overall")
      .orderBy("period_date", "desc")
      .limit(1)
      .executeTakeFirst();

    return {
      tenant,
      latestRun: latestRun ?? null,
      openFindingsBySeverity: openFindingsBySeverity.map((r) => ({ severity: r.severity, count: Number(r.count) })),
      healthScore: healthScore ?? null,
    };
  });
}
