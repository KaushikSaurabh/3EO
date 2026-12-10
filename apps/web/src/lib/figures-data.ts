import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { calculatePrecedingPeriod } from "@3eo/tasks/src/monthly-report/index.js";
import type { Period } from "./live-report";

// One figure on a figures page: which stored reading it is, and how a period of daily readings becomes one number.
export interface FigureSpec {
  /** The stored reading. */
  key: string;
  /** Which series of that reading (for example phones or desktop); omitted when there is only one. */
  series?: string;
  /** Take the number from this field recorded alongside the reading, not from the reading itself. */
  field?: string;
  label: string;
  /** sum: add the days up. mean: average the days. latest: the newest reading in the period. */
  how: "sum" | "mean" | "latest";
  /** Multiply the stored number before showing it (a share from 0 to 1 becomes a percentage). */
  scale?: number;
  lowerIsBetter?: boolean;
}

export interface Figure { points: Array<{ date: string; value: number }>; current: number | null; previous: number | null }

const reduce = (how: FigureSpec["how"], values: number[]): number | null => {
  if (!values.length) return null;
  if (how === "sum") return values.reduce((a, b) => a + b, 0);
  if (how === "mean") return values.reduce((a, b) => a + b, 0) / values.length;
  return values.at(-1)!;
};

interface Row { metric_key: string; dimensions_hash: string; day: string; value: string | number; dimensions: unknown }
const fieldOf = (dimensions: unknown, field: string): number | null => {
  const d = typeof dimensions === "string" ? (() => { try { return JSON.parse(dimensions) as unknown; } catch { return null; } })() : dimensions;
  const v = d && typeof d === "object" ? (d as Record<string, unknown>)[field] : null;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** The readings of one figure, for the period and the period before it. Pure, so it is tested without a database. */
export function figureFrom(spec: FigureSpec, rows: Row[], period: Period): Figure {
  const mine = rows
    .filter((r) => r.metric_key === spec.key && (!spec.series || r.dimensions_hash === spec.series))
    .map((r) => ({ date: r.day, value: spec.field ? fieldOf(r.dimensions, spec.field) : Number(r.value) }))
    .filter((p): p is { date: string; value: number } => p.value !== null && Number.isFinite(p.value))
    .map((p) => ({ date: p.date, value: p.value * (spec.scale ?? 1) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const points = mine.filter((p) => p.date >= period.start && p.date <= period.end);
  const before = mine.filter((p) => p.date < period.start);
  return { points, current: reduce(spec.how, points.map((p) => p.value)), previous: reduce(spec.how, before.map((p) => p.value)) };
}

/** The newest day any of these readings exists for, or null before the first one. */
export async function latestFigureDay(db: Kysely<Database>, tenantId: string, keys: string[]): Promise<string | null> {
  if (!keys.length) return null;
  return withTenant(db, tenantId, async (trx) => {
    const row = await trx.selectFrom("metrics").select(sql<string | null>`max(period_date)::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "in", keys).executeTakeFirst();
    return row?.day ?? null;
  });
}

export async function fetchFigures(db: Kysely<Database>, tenantId: string, period: Period, specs: FigureSpec[]): Promise<{ previous: Period; figures: Figure[] }> {
  const previous = calculatePrecedingPeriod(period.start, period.end);
  const keys = Array.from(new Set(specs.map((s) => s.key)));
  if (!keys.length) return { previous, figures: [] };
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx.selectFrom("metrics").select(["metric_key", "dimensions_hash", "value", "dimensions"]).select(sql<string>`period_date::text`.as("day"))
      .where("tenant_id", "=", tenantId).where("metric_key", "in", keys).where("period_date", ">=", previous.start).where("period_date", "<=", period.end).execute();
    return { previous, figures: specs.map((spec) => figureFrom(spec, rows, period)) };
  });
}
