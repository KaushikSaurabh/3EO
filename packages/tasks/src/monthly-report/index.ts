import type { StepContext, TaskModule } from "../types.js";
import {
  METRIC_CATALOG, SECTION_ORDER, SECTION_TITLES, humanizeKey,
  type MetricSpec, type SectionId, type Unit,
} from "./metric-catalog.js";

export interface MonthlyReportInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export interface MetricRow {
  metric_key: string;
  value: string | number;
  period_date?: string | Date;
  dimensions?: unknown;
}

export type Direction = "better" | "worse" | "flat" | "neutral" | "unknown";

export interface ReportMetric {
  key: string;
  label: string;
  /** "mobile", "desktop", a keyword, or null when the metric is not split. */
  dimension: string | null;
  unit: Unit;
  current: number | null;
  previous: number | null;
  delta: number | null;
  percentDelta: number | null; // null when the previous value is 0 or missing
  direction: Direction;
  /** True for figures that come from a test/sample data source and must not be acted on. */
  sample: boolean;
  /** True when both values are tiny counts, so a percentage change is mostly noise. */
  lowVolume: boolean;
  daysCurrent: number;
  daysPrevious: number;
  help: string;
}

export interface ReportSection {
  id: SectionId;
  title: string;
  metrics: ReportMetric[];
}

export interface MonthlyReportContent {
  version: 2;
  period: { start: string; end: string };
  previousPeriod: { start: string; end: string };
  sections: ReportSection[];
  /** Plain-language caveats a reader needs before trusting the numbers. */
  notes: string[];
  headline: {
    totalMetricsTracked: number;
    improvedMetricsCount: number;
    declinedMetricsCount: number;
    unchangedMetricsCount: number;
    sampleMetricsCount: number;
  };
}

/** Rows that list what is behind a total (each search, each page). They never count as a report figure. */
export const BREAKDOWN_KEYS = new Set(["gsc_top_query", "gsc_top_page"]);

export interface ComposeOptions {
  /** True only when the DataForSEO client is confirmed to be in live (billed) mode. Default false: sample. */
  dataforseoLive?: boolean;
}

/**
 * Calculates preceding period date range given current periodStart and periodEnd.
 */
export function calculatePrecedingPeriod(periodStart: string, periodEnd: string): { start: string; end: string } {
  const startDate = new Date(periodStart);
  const endDate = new Date(periodEnd);
  const durationMs = endDate.getTime() - startDate.getTime() + 24 * 60 * 60 * 1000;

  const prevEndDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
  const prevStartDate = new Date(prevEndDate.getTime() - durationMs + 24 * 60 * 60 * 1000);

  return {
    start: prevStartDate.toISOString().slice(0, 10),
    end: prevEndDate.toISOString().slice(0, 10),
  };
}

interface Point { date: string; value: number }
interface Group { key: string; dim: string | null; cur: Point[]; prev: Point[] }
interface PeriodTotals { clicks: number; impressions: number; impressionsByDate: Map<string, number> }

const dayOf = (row: MetricRow): string =>
  row.period_date == null ? "" : typeof row.period_date === "string" ? row.period_date.slice(0, 10) : row.period_date.toISOString().slice(0, 10);

function dimsOf(row: MetricRow): Record<string, unknown> {
  const d = row.dimensions;
  if (typeof d === "string") { try { return JSON.parse(d) ?? {}; } catch { return {}; } }
  return d && typeof d === "object" ? (d as Record<string, unknown>) : {};
}

function dimensionLabel(spec: MetricSpec | undefined, dims: Record<string, unknown>): string | null {
  if (spec?.splitBy === "strategy") return String(dims.strategy ?? "all");
  if (spec?.splitBy === "keyword") return String(dims.keyword ?? "unknown");
  if (spec?.splitBy === "model") return String(dims.model ?? "all");
  return null;
}

function totalsOf(rows: MetricRow[]): PeriodTotals {
  const t: PeriodTotals = { clicks: 0, impressions: 0, impressionsByDate: new Map() };
  for (const r of rows) {
    const v = Number(r.value);
    if (!Number.isFinite(v)) continue;
    if (r.metric_key === "gsc_clicks") t.clicks += v;
    if (r.metric_key === "gsc_impressions") {
      t.impressions += v;
      t.impressionsByDate.set(dayOf(r), (t.impressionsByDate.get(dayOf(r)) ?? 0) + v);
    }
  }
  return t;
}

function aggregate(spec: MetricSpec, pts: Point[], totals: PeriodTotals): number | null {
  if (spec.agg === "ctr") return totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : null;
  if (pts.length === 0) return null;
  const scale = spec.scale ?? 1;
  switch (spec.agg) {
    case "sum": return pts.reduce((a, p) => a + p.value, 0) * scale;
    case "mean": return (pts.reduce((a, p) => a + p.value, 0) / pts.length) * scale;
    case "latest": return [...pts].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!.value * scale;
    case "position": {
      // Search Console stores position 0 on days with no impressions; those are "no data", not "top of Google".
      let weight = 0, total = 0;
      for (const p of pts) {
        const w = totals.impressionsByDate.get(p.date) ?? 0;
        if (w > 0 && p.value > 0) { weight += w; total += p.value * w; }
      }
      return weight > 0 ? total / weight : null;
    }
  }
}

function judge(spec: MetricSpec | undefined, cur: number | null, prev: number | null, pct: number | null): Direction {
  if (cur === null || prev === null) return "unknown";
  const delta = cur - prev;
  const tiny = pct !== null ? Math.abs(pct) < 2 : delta === 0;
  if (delta === 0 || tiny) return "flat";
  if (!spec || spec.higherIsBetter === null) return "neutral";
  return (delta > 0) === spec.higherIsBetter ? "better" : "worse";
}

const round = (n: number | null, dp = 4): number | null => (n === null ? null : Number(n.toFixed(dp)));

/**
 * Pure function: raw daily metric rows for two periods -> a readable, correctly aggregated report.
 * Every metric is reduced with the rule its meaning requires (see metric-catalog.ts).
 */
export function composeMonthlyReport(
  currentRows: MetricRow[],
  previousRows: MetricRow[],
  periodStart: string,
  periodEnd: string,
  options: ComposeOptions = {}
): MonthlyReportContent {
  const prevPeriod = calculatePrecedingPeriod(periodStart, periodEnd);

  const groups = new Map<string, Group>();
  const add = (rows: MetricRow[], side: "cur" | "prev") => {
    for (const row of rows) {
      // Per-search and per-page rows are a breakdown of the search totals, not figures of their own.
      if (BREAKDOWN_KEYS.has(row.metric_key)) continue;
      const v = Number(row.value);
      if (!Number.isFinite(v)) continue;
      const spec = METRIC_CATALOG[row.metric_key];
      const dim = dimensionLabel(spec, dimsOf(row));
      const id = `${row.metric_key}\u0000${dim ?? ""}`;
      const g = groups.get(id) ?? { key: row.metric_key, dim, cur: [], prev: [] };
      g[side].push({ date: dayOf(row), value: v });
      groups.set(id, g);
    }
  };
  add(currentRows, "cur");
  add(previousRows, "prev");

  const curTotals = totalsOf(currentRows);
  const prevTotals = totalsOf(previousRows);
  const catalogOrder = Object.keys(METRIC_CATALOG);
  const bySection = new Map<SectionId, ReportMetric[]>();

  for (const g of groups.values()) {
    const known = METRIC_CATALOG[g.key];
    // Unknown keys are never guessed at: shown as the newest reading, with no good/bad judgement.
    const spec: MetricSpec = known ?? {
      label: humanizeKey(g.key), section: "other", agg: "latest", unit: "unitless", higherIsBetter: null, source: "internal",
      help: "Shown as the newest recorded value.",
    };
    const current = round(aggregate(spec, g.cur, curTotals));
    const previous = round(aggregate(spec, g.prev, prevTotals));
    const delta = current !== null && previous !== null ? round(current - previous) : null;
    const percentDelta = delta !== null && previous !== null && previous !== 0 ? round((delta / Math.abs(previous)) * 100, 2) : null;
    const sample = spec.source === "dataforseo" && !options.dataforseoLive;
    const metric: ReportMetric = {
      key: g.key,
      label: spec.label,
      dimension: g.dim,
      unit: spec.unit,
      current, previous, delta, percentDelta,
      direction: sample ? "unknown" : judge(known, current, previous, percentDelta),
      sample,
      lowVolume: spec.unit === "count" && spec.agg === "sum" && Math.max(Math.abs(current ?? 0), Math.abs(previous ?? 0)) < 10,
      daysCurrent: new Set(g.cur.map((p) => p.date)).size || g.cur.length,
      daysPrevious: new Set(g.prev.map((p) => p.date)).size || g.prev.length,
      help: spec.help,
    };
    const list = bySection.get(spec.section) ?? [];
    list.push(metric);
    bySection.set(spec.section, list);
  }

  const sections: ReportSection[] = SECTION_ORDER.flatMap((id) => {
    let metrics = bySection.get(id) ?? [];
    metrics.sort((a, b) => {
      const ai = catalogOrder.indexOf(a.key), bi = catalogOrder.indexOf(b.key);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi) || String(a.dimension).localeCompare(String(b.dimension));
    });
    if (id === "keywords") metrics = [...metrics].sort((a, b) => (b.current ?? 0) - (a.current ?? 0)).slice(0, 5);
    return metrics.length ? [{ id, title: SECTION_TITLES[id], metrics }] : [];
  });

  const all = sections.flatMap((s) => s.metrics);
  const judged = all.filter((m) => !m.sample);
  const notes: string[] = [];
  if (all.some((m) => m.sample)) {
    notes.push("Backlink and keyword figures are sample data, not real measurements, and are left out of the better and worse counts. Do not act on them.");
  }
  const lastSearchDay = currentRows.filter((r) => r.metric_key === "gsc_impressions").map(dayOf).filter(Boolean).sort().at(-1);
  if (lastSearchDay && new Date(periodEnd).getTime() - new Date(lastSearchDay).getTime() > 2 * 86_400_000) {
    notes.push(`Google Search data in this report ends on ${lastSearchDay}, so the last days of the period are missing. Search Console reports lag by a few days.`);
  }
  if (all.some((m) => m.lowVolume)) {
    notes.push("Some counts are very small (under 10), so a large percentage change can be just one or two events.");
  }

  return {
    version: 2,
    period: { start: periodStart, end: periodEnd },
    previousPeriod: prevPeriod,
    sections,
    notes,
    headline: {
      totalMetricsTracked: all.length,
      improvedMetricsCount: judged.filter((m) => m.direction === "better").length,
      declinedMetricsCount: judged.filter((m) => m.direction === "worse").length,
      unchangedMetricsCount: judged.filter((m) => m.direction === "flat").length,
      sampleMetricsCount: all.filter((m) => m.sample).length,
    },
  };
}

export const monthlyReportTask: TaskModule = {
  taskId: "monthly-report",
  steps: [
    {
      name: "compose_and_write",
      run: async (ctx: StepContext, input: MonthlyReportInput) => {
        const { runId, periodStart, periodEnd } = input;
        const prevPeriod = calculatePrecedingPeriod(periodStart, periodEnd);

        const read = (from: string, to: string) =>
          ctx.db
            .selectFrom("metrics")
            .where("tenant_id", "=", ctx.tenantId)
            .where("period_date", ">=", from)
            .where("period_date", "<=", to)
            .select(["metric_key", "value", "period_date", "dimensions"])
            .execute();

        const [currentMetrics, previousMetrics] = await Promise.all([read(periodStart, periodEnd), read(prevPeriod.start, prevPeriod.end)]);

        const content = composeMonthlyReport(currentMetrics, previousMetrics, periodStart, periodEnd, {
          dataforseoLive: ctx.clients.dataforseo?.sandbox === false,
        });

        const storageRef = JSON.stringify(content);

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: runId,
            kind: "monthly_report",
            period_start: periodStart,
            period_end: periodEnd,
            storage_ref: storageRef,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        ctx.logger.info("monthly-report: written artifact", { artifactId: artifact.id });

        return { artifactId: artifact.id, content };
      },
    },
  ],
};
