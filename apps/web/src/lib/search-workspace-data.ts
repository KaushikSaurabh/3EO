import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

// What one research check has measured, what it is set to watch, and when it runs.

export interface WorkspaceSeries {
  /** The keyword or site the readings are for; null when the figure is not split. */
  name: string | null;
  metric: string;
  /** Oldest first. */
  points: Array<{ date: string; value: number }>;
  latest: { date: string; value: number; costPerClick: number | null; competition: string | null };
}
export interface SearchWorkspace {
  series: WorkspaceSeries[];
  schedule: { howOften: string; lastRun: Date | null; nextRun: Date } | null;
  keywords: string[];
  competitors: string[];
}

const record = (v: unknown): Record<string, unknown> => {
  const parsed = typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return null; } })() : v;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: string | undefined) => (v ?? "").split(",").map((item) => item.trim()).filter(Boolean);

/** Readings grouped into one series per keyword or site, newest reading last. Pure, so it is tested without a database. */
export function groupSeries(rows: Array<{ metric_key: string; dimensions_hash: string; day: string; value: string | number; dimensions: unknown }>): WorkspaceSeries[] {
  const groups = new Map<string, WorkspaceSeries>();
  for (const row of [...rows].sort((a, b) => a.day.localeCompare(b.day))) {
    const value = Number(row.value);
    if (!Number.isFinite(value)) continue;
    const dims = record(row.dimensions);
    const key = `${row.metric_key}\u0000${row.dimensions_hash}`;
    const cost = typeof dims.cpc === "number" && Number.isFinite(dims.cpc) ? dims.cpc : null;
    const series = groups.get(key) ?? { name: text(dims.keyword) ?? text(dims.domain) ?? text(dims.competitor), metric: row.metric_key, points: [], latest: { date: row.day, value, costPerClick: cost, competition: text(dims.competition) } };
    // Two readings on one day: the later row replaces the earlier, so a day is never counted twice.
    if (series.points.at(-1)?.date === row.day) series.points.pop();
    series.points.push({ date: row.day, value });
    series.latest = { date: row.day, value, costPerClick: cost, competition: text(dims.competition) };
    groups.set(key, series);
  }
  return [...groups.values()].sort((a, b) => b.latest.value - a.latest.value || (a.name ?? "").localeCompare(b.name ?? ""));
}

export async function fetchSearchWorkspace(db: Kysely<Database>, tenantId: string, input: { taskId: string; metricKeys: string[] }): Promise<SearchWorkspace> {
  return withTenant(db, tenantId, async (trx) => {
    // ponytail: the newest 2,000 readings cover 90 days of 20 keywords; page the query if a brand tracks far more.
    const rows = await trx.selectFrom("metrics").select(["metric_key", "dimensions_hash", "value", "dimensions"]).select(sql<string>`period_date::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "in", input.metricKeys).orderBy("period_date", "desc").limit(2000).execute();
    const schedule = await trx.selectFrom("tenant_task_schedules").select(["cadence", "last_run_at", "next_run_at"])
      .where("tenant_id", "=", tenantId).where("task_id", "=", input.taskId).executeTakeFirst();
    const settings = await trx.selectFrom("tenant_properties").select(["property_type", "property_id"])
      .where("tenant_id", "=", tenantId).where("provider", "=", "seo").where("property_type", "in", ["target_keywords", "competitor_domains"]).execute();
    const setting = (type: string) => list(settings.find((s) => s.property_type === type)?.property_id);
    return {
      series: groupSeries(rows),
      schedule: schedule ? { howOften: schedule.cadence, lastRun: schedule.last_run_at, nextRun: schedule.next_run_at } : null,
      keywords: setting("target_keywords"),
      competitors: setting("competitor_domains"),
    };
  });
}
