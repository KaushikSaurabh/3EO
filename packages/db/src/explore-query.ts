import { Kysely, sql } from "kysely";
import type { Database } from "./types.js";
import { withTenant } from "./client.js";

export interface ExploreQueryParams {
  tenantId: string;
  metricKeys?: string[];
  findingTypes?: string[];
  dateFrom?: string;
  dateTo?: string;
  groupBy?: "day" | "week" | "month";
}

export interface ExploreDataResult {
  metrics: Array<{
    period: string;
    metric_key: string;
    dimensions: Record<string, unknown>;
    value: number;
  }>;
  findings: Array<{
    id: string;
    finding_type: string;
    severity: string;
    entity_url: string | null;
    detail: Record<string, unknown>;
    first_seen_at: Date;
    last_seen_at: Date;
    resolved_at: Date | null;
  }>;
}

export async function exploreQuery(
  db: Kysely<Database>,
  params: ExploreQueryParams
): Promise<ExploreDataResult> {
  const { tenantId, metricKeys, findingTypes, dateFrom, dateTo, groupBy = "day" } = params;

  if (!tenantId || tenantId.trim() === "") {
    throw new Error("tenantId is required and cannot be empty");
  }

  if (groupBy !== "day" && groupBy !== "week" && groupBy !== "month") {
    throw new Error(`Invalid groupBy value: ${groupBy}. Must be 'day', 'week', or 'month'.`);
  }

  return withTenant(db, tenantId, async (trx) => {
    // 1. Query Metrics
    let metricsQuery = trx
      .selectFrom("metrics")
      .select([
        // ::date so the driver yields the plain "YYYY-MM-DD" string (see client.ts DATE parser), not a
        // timestamp it would turn into a local-timezone Date that shifts every bucket by a day off UTC.
        sql<string>`date_trunc(${sql.lit(groupBy)}, period_date)::date`.as("period"),
        "metric_key",
        "dimensions",
        sql<number>`sum(value)`.as("value")
      ])
      .groupBy([
        sql`date_trunc(${sql.lit(groupBy)}, period_date)::date`,
        "metric_key",
        "dimensions"
      ])
      .orderBy("period", "asc");

    if (metricKeys && metricKeys.length > 0) {
      metricsQuery = metricsQuery.where("metric_key", "in", metricKeys);
    }
    if (dateFrom) {
      metricsQuery = metricsQuery.where("period_date", ">=", dateFrom);
    }
    if (dateTo) {
      metricsQuery = metricsQuery.where("period_date", "<=", dateTo);
    }

    // 2. Query Findings
    let findingsQuery = trx
      .selectFrom("findings")
      .select([
        "id",
        "finding_type",
        "severity",
        "entity_url",
        "detail",
        "first_seen_at",
        "last_seen_at",
        "resolved_at"
      ])
      .orderBy("first_seen_at", "desc");

    if (findingTypes && findingTypes.length > 0) {
      findingsQuery = findingsQuery.where("finding_type", "in", findingTypes);
    }
    if (dateFrom) {
      findingsQuery = findingsQuery.where("first_seen_at", ">=", new Date(dateFrom));
    }
    if (dateTo) {
      // Typically dateTo represents the end of the day, but we'll use it directly
      // Users could pass an ISO string with time
      findingsQuery = findingsQuery.where("first_seen_at", "<=", new Date(dateTo));
    }

    const [rawMetrics, findings] = await Promise.all([
      metricsQuery.execute(),
      findingsQuery.execute()
    ]);

    // Format metrics values and dates
    const metrics = rawMetrics.map(m => ({
      ...m,
      // Date from postgres trunc comes as Date object, format as string
      period: typeof m.period === 'string' ? m.period : (m.period as unknown as Date).toISOString(),
      // Sum returns string in node-postgres by default
      value: Number(m.value)
    }));

    // detail comes out as record type due to kysely typings
    return {
      metrics: metrics as ExploreDataResult["metrics"],
      findings: findings as ExploreDataResult["findings"]
    };
  });
}
