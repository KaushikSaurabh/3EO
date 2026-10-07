import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

export interface MetricPoint {
  period_date: string;
  value: string;
}

// Real confirmed metric_key values (verified against the actual task source,
// not guessed - see packages/tasks/src/health-score/index.ts,
// packages/tasks/src/ga4-analysis/index.ts, packages/tasks/src/gsc-health/index.ts,
// packages/tasks/src/psi-cwv/index.ts):
//   health-score: health_score_overall, health_score_seo, health_score_aeo, health_score_geo
//   ga4-analysis: ga4_sessions, ga4_active_users, ga4_conversions, ga4_engagement_rate
//   gsc-health:   gsc_clicks, gsc_impressions, gsc_ctr, gsc_position
//   psi-cwv:      psi_cls, psi_inp, psi_lcp, psi_performance_score
// `value` stays a string (NUMERIC comes back as string from node-postgres by
// default, same reason metrics.value is typed `string` in packages/db).
//
// psi-cwv is genuinely multi-dimensional (verified live 2026-10-07): every
// one of its four keys has two concurrent series, dimensions_hash
// "desktop_lab" and "mobile_lab" (dimensions: {source:"lab",strategy:"desktop"|"mobile"}).
// An unscoped fetchMetricSeries call against a psi_* key interleaves both
// devices' values under one series - exactly the risk this file's own
// comment on fetchMetricSeriesMulti already named. Call fetchMetricDimensions
// first for any metric_key you haven't already confirmed is single-series,
// then pass the real dimensionsHash through. gsc-health/ga4-analysis/
// health-score remain single-series (confirmed in rounds 001/002) and don't
// need this.
export async function fetchMetricSeries(
  db: Kysely<Database>,
  tenantId: string,
  metricKey: string,
  limit = 90,
  dimensionsHash?: string
): Promise<MetricPoint[]> {
  return withTenant(db, tenantId, (trx) => {
    let query = trx
      .selectFrom("metrics")
      .select(["period_date", "value"])
      .where("tenant_id", "=", tenantId)
      .where("metric_key", "=", metricKey);
    if (dimensionsHash) query = query.where("dimensions_hash", "=", dimensionsHash);
    return query.orderBy("period_date", "desc").limit(limit).execute();
  });
}

export interface MetricDimension {
  dimensions_hash: string;
  dimensions: Record<string, unknown>;
}

// Discovers the real concurrent series for a metric_key, so a dimensionsHash
// is never guessed. `dimensions` is JSONB; parse defensively like
// findings-data.ts does for `detail` - the driver has returned either a
// string or an already-parsed object depending on path in this codebase.
export async function fetchMetricDimensions(db: Kysely<Database>, tenantId: string, metricKey: string): Promise<MetricDimension[]> {
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx
      .selectFrom("metrics")
      .select(["dimensions_hash", "dimensions"])
      .where("tenant_id", "=", tenantId)
      .where("metric_key", "=", metricKey)
      .groupBy(["dimensions_hash", "dimensions"])
      .execute();
    return rows.map((row) => ({
      dimensions_hash: row.dimensions_hash,
      dimensions: typeof row.dimensions === "string" ? JSON.parse(row.dimensions) : row.dimensions,
    }));
  });
}

export interface MetricPointWithDimensions extends MetricPoint {
  dimensions: Record<string, unknown>;
}

// backlinks_summary bundles real extra fields (rank, referringDomains,
// backlinksSpamScore) into `dimensions` alongside each point's `value` -
// verified live 2026-10-07, dimensions_hash is "none" (single series, not
// psi-cwv's multi-series case) but the dimensions payload itself carries
// meaningful per-point data that plain fetchMetricSeries silently drops.
// Use this instead of fetchMetricSeries when that's true for a metric_key;
// gsc-health/ga4-analysis/health-score/psi-cwv don't carry extra fields
// here and don't need it.
//
// keyword_search_volume is BOTH cases at once (verified live 2026-10-07):
// it's genuinely multi-series like psi-cwv (dimensions_hash is the real
// keyword string itself, e.g. "seo"/"phone"/"watch") AND each series
// carries extra fields like backlinks_summary (dimensions: {keyword, cpc,
// competition}). Call fetchMetricDimensions first to discover the real
// keywords, then pass each real dimensions_hash through this function's
// optional 5th param to get that one keyword's series without losing its
// cpc/competition fields or mixing it with the others.
export async function fetchMetricSeriesWithDimensions(
  db: Kysely<Database>,
  tenantId: string,
  metricKey: string,
  limit = 90,
  dimensionsHash?: string
): Promise<MetricPointWithDimensions[]> {
  return withTenant(db, tenantId, async (trx) => {
    let query = trx
      .selectFrom("metrics")
      .select(["period_date", "value", "dimensions"])
      .where("tenant_id", "=", tenantId)
      .where("metric_key", "=", metricKey);
    if (dimensionsHash) query = query.where("dimensions_hash", "=", dimensionsHash);
    const rows = await query.orderBy("period_date", "desc").limit(limit).execute();
    return rows.map((row) => ({
      period_date: row.period_date,
      value: row.value,
      dimensions: typeof row.dimensions === "string" ? JSON.parse(row.dimensions) : row.dimensions,
    }));
  });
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
