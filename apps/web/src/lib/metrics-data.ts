import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

export interface MetricPoint {
  period_date: string;
  value: string;
}

// Real confirmed metric_key values (verified against the actual task source,
// not guessed - see packages/tasks/src/health-score/index.ts,
// packages/tasks/src/ga4-analysis/index.ts, packages/tasks/src/gsc-health/index.ts):
//   health-score: health_score_overall, health_score_seo, health_score_aeo, health_score_geo
//   ga4-analysis: ga4_sessions, ga4_active_users, ga4_conversions, ga4_engagement_rate
//   gsc-health:   gsc_clicks, gsc_impressions, gsc_ctr, gsc_position
// `value` stays a string (NUMERIC comes back as string from node-postgres by
// default, same reason metrics.value is typed `string` in packages/db).
export async function fetchMetricSeries(
  db: Kysely<Database>,
  tenantId: string,
  metricKey: string,
  limit = 90
): Promise<MetricPoint[]> {
  return withTenant(db, tenantId, (trx) =>
    trx
      .selectFrom("metrics")
      .select(["period_date", "value"])
      .where("tenant_id", "=", tenantId)
      .where("metric_key", "=", metricKey)
      .orderBy("period_date", "desc")
      .limit(limit)
      .execute()
  );
}

// One query per call, not a single IN(...) query: dimensions_hash means a
// metric_key can have multiple concurrent series (e.g. per-device, per-page)
// and collapsing them into one unordered result would silently mix series.
// At pilot scale (a handful of keys, low row counts) N small queries is the
// simplest correct option - revisit only if this becomes a real hot path.
export async function fetchMetricSeriesMulti(
  db: Kysely<Database>,
  tenantId: string,
  metricKeys: string[],
  limit = 90
): Promise<Record<string, MetricPoint[]>> {
  const result: Record<string, MetricPoint[]> = {};
  for (const key of metricKeys) {
    result[key] = await fetchMetricSeries(db, tenantId, key, limit);
  }
  return result;
}
