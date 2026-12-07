import type { Kysely } from "kysely";
// Deep import, not the "@3eo/db" barrel - see src/lib/db.ts's comment.
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

export interface OverviewData {
  tenant: { id: string; name: string } | null;
  latestRun: { status: string; started_at: Date; finished_at: Date | null } | null;
  openFindingsBySeverity: Array<{ severity: string; count: number }>;
  healthScore: { value: string; period_date: string } | null;
  pillarScores: Record<"health_score_seo" | "health_score_aeo" | "health_score_geo", { value: string; period_date: string } | null>;
}

// The caller passes the brand it already authorized via fetchPilotTenant. This function must
// NEVER choose a tenant itself: doing so once bypassed the access check (it picked the oldest
// brand regardless of who was signed in). auth-guard.test.ts fails if a data function does that again.
export async function fetchOverviewData(db: Kysely<Database>, brand: { id: string; name: string }): Promise<OverviewData> {
  const tenant = { id: brand.id, name: brand.name };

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
    // rather than guessed. Round 016: also reads the per-pillar
    // "health_score_seo"/"_aeo"/"_geo" keys (same task, same real
    // contract) for Overview's health-stage breakdown column - the trend
    // history itself is fetched separately in page.tsx via the existing
    // metrics-data.ts functions, not duplicated here.
    const pillarKeys = ["health_score_seo", "health_score_aeo", "health_score_geo"] as const;
    const [healthScore, ...pillarRows] = await Promise.all([
      trx.selectFrom("metrics").select(["value", "period_date"]).where("metric_key", "=", "health_score_overall").orderBy("period_date", "desc").limit(1).executeTakeFirst(),
      ...pillarKeys.map((key) => trx.selectFrom("metrics").select(["value", "period_date"]).where("metric_key", "=", key).orderBy("period_date", "desc").limit(1).executeTakeFirst()),
    ]);
    const pillarScores = Object.fromEntries(pillarKeys.map((key, index) => [key, pillarRows[index] ?? null])) as OverviewData["pillarScores"];

    return {
      tenant,
      latestRun: latestRun ?? null,
      openFindingsBySeverity: openFindingsBySeverity.map((r) => ({ severity: r.severity, count: Number(r.count) })),
      healthScore: healthScore ?? null,
      pillarScores,
    };
  });
}
