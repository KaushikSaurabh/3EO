import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { calculatePrecedingPeriod } from "@3eo/tasks/src/monthly-report/index.js";
import type { Period } from "./live-report";

// Google Search figures for one period and the period before it, from the daily readings.

export interface SearchDay { date: string; shown: number; clicks: number; position: number | null }
export interface SearchTotals {
  shown: number; clicks: number;
  /** Clicks as a share of times shown, 0 to 1. Null when the site was never shown. */
  clickRate: number | null;
  /** Average position weighted by how often the site was shown, so a quiet day does not count like a busy one. */
  position: number | null;
  days: number;
}

export function summarise(days: SearchDay[]): SearchTotals {
  const shown = days.reduce((sum, d) => sum + d.shown, 0), clicks = days.reduce((sum, d) => sum + d.clicks, 0);
  // A day the site was not shown has no position: it is left out, never counted as position 0.
  const ranked = days.filter((d) => d.shown > 0 && d.position !== null && d.position > 0);
  const weight = ranked.reduce((sum, d) => sum + d.shown, 0);
  return { shown, clicks, clickRate: shown ? clicks / shown : null, position: weight ? ranked.reduce((sum, d) => sum + d.position! * d.shown, 0) / weight : null, days: days.length };
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** Average times shown on each day of the week, Monday first. */
export function byWeekday(days: SearchDay[]): Array<{ day: string; average: number }> {
  return WEEKDAYS.map((day, index) => {
    const matching = days.filter((d) => (new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7 === index);
    return { day, average: matching.length ? matching.reduce((sum, d) => sum + d.shown, 0) / matching.length : 0 };
  });
}

/** The newest day Google has reported, or null before the first reading. Its reports run a few days behind. */
export async function latestSearchDay(db: Kysely<Database>, tenantId: string): Promise<string | null> {
  return withTenant(db, tenantId, async (trx) => {
    const row = await trx.selectFrom("metrics").select(sql<string | null>`max(period_date)::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "=", "gsc_impressions").executeTakeFirst();
    return row?.day ?? null;
  });
}

export interface SearchAnalytics { period: Period; previous: Period; days: SearchDay[]; totals: SearchTotals; before: SearchTotals; openIssues: number }

export async function fetchSearchAnalytics(db: Kysely<Database>, tenantId: string, period: Period): Promise<SearchAnalytics> {
  const previous = calculatePrecedingPeriod(period.start, period.end);
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx.selectFrom("metrics").select(["metric_key", "value"]).select(sql<string>`period_date::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "in", ["gsc_impressions", "gsc_clicks", "gsc_position"])
      .where("period_date", ">=", previous.start).where("period_date", "<=", period.end).execute();
    const byDay = new Map<string, SearchDay>();
    for (const row of rows) {
      const value = Number(row.value);
      if (!Number.isFinite(value)) continue;
      const day = byDay.get(row.day) ?? { date: row.day, shown: 0, clicks: 0, position: null };
      if (row.metric_key === "gsc_impressions") day.shown = value; else if (row.metric_key === "gsc_clicks") day.clicks = value; else day.position = value;
      byDay.set(row.day, day);
    }
    const all = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    const days = all.filter((d) => d.date >= period.start), earlier = all.filter((d) => d.date < period.start);
    const open = await trx.selectFrom("findings").select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("task_id", "in", ["gsc-technical-health", "sitemap-review"]).where("resolved_at", "is", null).where("severity", "!=", "info").executeTakeFirstOrThrow();
    return { period, previous, days, totals: summarise(days), before: summarise(earlier), openIssues: Number(open.n) };
  });
}

export interface TopRow { name: string; shown: number; clicks: number; position: number | null }
export interface TopSearch { window: Period; queries: TopRow[]; pages: TopRow[] }

/** Stored rows for one snapshot, as rows for the page: most shown first. Pure, so it is tested without a database. */
export function topRows(rows: Array<{ value: string | number; dimensions: unknown }>, kind: "query" | "page"): TopRow[] {
  return rows.flatMap((row) => {
    const d = typeof row.dimensions === "string" ? (() => { try { return JSON.parse(row.dimensions as string) as unknown; } catch { return null; } })() : row.dimensions;
    if (!d || typeof d !== "object") return [];
    const dims = d as Record<string, unknown>;
    const name = typeof dims[kind] === "string" ? (dims[kind] as string) : "";
    const shown = Number(row.value);
    if (!name || !Number.isFinite(shown)) return [];
    const position = typeof dims.position === "number" && dims.position > 0 ? dims.position : null;
    return [{ name, shown, clicks: typeof dims.clicks === "number" ? dims.clicks : 0, position }];
  }).sort((a, b) => b.shown - a.shown || b.clicks - a.clicks || a.name.localeCompare(b.name));
}

/**
 * The searches and pages behind the totals. They are saved as a snapshot of a 28-day window, so this returns
 * the newest snapshot that ends on or before `end`, with the window it covers. Null before the first one.
 */
export async function fetchTopSearch(db: Kysely<Database>, tenantId: string, end: string): Promise<TopSearch | null> {
  return withTenant(db, tenantId, async (trx) => {
    const newest = await trx.selectFrom("metrics").select(sql<string | null>`max(period_date)::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "in", ["gsc_top_query", "gsc_top_page"]).where("period_date", "<=", end).executeTakeFirst();
    if (!newest?.day) return null;
    const rows = await trx.selectFrom("metrics").select(["metric_key", "value", "dimensions"])
      .where("tenant_id", "=", tenantId).where("metric_key", "in", ["gsc_top_query", "gsc_top_page"]).where("period_date", "=", newest.day).execute();
    const first = rows.map((r) => (typeof r.dimensions === "string" ? JSON.parse(r.dimensions) : r.dimensions) as { windowStart?: unknown }).find((d) => typeof d?.windowStart === "string");
    return {
      window: { start: typeof first?.windowStart === "string" ? first.windowStart : newest.day, end: newest.day },
      queries: topRows(rows.filter((r) => r.metric_key === "gsc_top_query"), "query"),
      pages: topRows(rows.filter((r) => r.metric_key === "gsc_top_page"), "page"),
    };
  });
}
