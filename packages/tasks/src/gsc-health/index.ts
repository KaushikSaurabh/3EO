import type { StepContext, TaskModule, GscSearchAnalyticsRow, GscQueryRow, GscPageRow } from "../types.js";

export interface GscHealthStepInput {
  siteUrl: string;
  runId: string;
  periodDates: string[]; // trailing window, e.g. last 5 days — GSC data isn't final for 48-72h (BUILD_PLAN.md §2)
}

/**
 * Turns raw GSC rows into the `metrics` table's long-format shape. A pure
 * function on purpose — the thing under test here is "did we shape the
 * upsert correctly," not "does the DB accept it," so it doesn't need a
 * live database to verify.
 */
export function toMetricsRows(
  rows: GscSearchAnalyticsRow[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  return rows.flatMap((row) => {
    const dims = {}; // no breakdown dimensions for this task — whole-property daily totals
    const dimensionsHash = "none";
    const common = {
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      dimensions: dims,
      dimensions_hash: dimensionsHash,
      period_date: row.date,
    };
    return [
      { ...common, metric_key: "gsc_clicks", value: row.clicks },
      { ...common, metric_key: "gsc_impressions", value: row.impressions },
      { ...common, metric_key: "gsc_ctr", value: row.ctr },
      { ...common, metric_key: "gsc_position", value: row.position },
    ];
  });
}

// The searches and pages behind the daily totals. Google only gives these for a span of days, so each run
// saves one snapshot: the top rows for the 28 days ending 3 days before the run (its figures are not final sooner).
export const TOP_QUERY_KEY = "gsc_top_query";
export const TOP_PAGE_KEY = "gsc_top_page";
export const BREAKDOWN_LIMIT = 50;
const BREAKDOWN_DAYS = 28;
const SETTLE_DAYS = 3;
const DAY_MS = 86_400_000;

/** The 28-day window whose last day is 3 days before `today`. */
export function breakdownWindow(today: string): { startDate: string; endDate: string } {
  const end = new Date(`${today}T00:00:00Z`).getTime() - SETTLE_DAYS * DAY_MS;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { startDate: iso(end - (BREAKDOWN_DAYS - 1) * DAY_MS), endDate: iso(end) };
}

export interface Breakdown { queries: GscQueryRow[]; pages: GscPageRow[]; window: { startDate: string; endDate: string } }

/**
 * One row per search and per page, dated by the window's last day. The value is times shown; clicks and
 * position travel with it. The row's identity is the search or page itself, so tomorrow's snapshot is a new
 * dated row and a re-run of today's replaces today's.
 */
export function toBreakdownRows(b: Breakdown, ctx: { tenantId: string; taskId: string; runId: string }) {
  const row = (metric_key: string, kind: "query" | "page", name: string, r: { clicks: number; impressions: number; position: number }) => {
    const label = name.trim().slice(0, 300);
    return {
      tenant_id: ctx.tenantId, task_id: ctx.taskId, run_id: ctx.runId, metric_key,
      dimensions: { [kind]: label, clicks: r.clicks, position: r.position, windowStart: b.window.startDate },
      dimensions_hash: label, period_date: b.window.endDate, value: r.impressions,
    };
  };
  // Two rows with the same identity in one statement would make the upsert fail, so the first (largest) wins.
  const unique = <T>(rows: T[], key: (r: T) => string) => rows.filter((r, i) => key(r).trim() !== "" && rows.findIndex((o) => key(o).trim().slice(0, 300) === key(r).trim().slice(0, 300)) === i);
  return [
    ...unique(b.queries, (q) => q.query).slice(0, BREAKDOWN_LIMIT).map((q) => row(TOP_QUERY_KEY, "query", q.query, q)),
    ...unique(b.pages, (pg) => pg.page).slice(0, BREAKDOWN_LIMIT).map((pg) => row(TOP_PAGE_KEY, "page", pg.page, pg)),
  ];
}

export const gscHealthTask: TaskModule = {
  taskId: "gsc-health",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: GscHealthStepInput) => {
        if (!ctx.clients.gsc) {
          throw new Error("gsc-health: gsc client is not configured on ctx.clients.gsc");
        }
        const dates = input.periodDates;
        const rows = await ctx.clients.gsc.fetchSearchAnalytics(input.siteUrl, {
          startDate: dates[dates.length - 1] ?? dates[0],
          endDate: dates[0],
        });
        ctx.logger.info("gsc-health: fetched search analytics", {
          siteUrl: input.siteUrl,
          rowCount: rows.length,
        });
        return { rows, runId: input.runId, siteUrl: input.siteUrl, today: dates[0] };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { rows: GscSearchAnalyticsRow[]; runId: string; siteUrl?: string; today?: string }) => {
        const next = { runId: input.runId, siteUrl: input.siteUrl, today: input.today };
        const metricsRows = toMetricsRows(input.rows, {
          tenantId: ctx.tenantId,
          taskId: "gsc-health",
          runId: input.runId,
        });
        if (metricsRows.length === 0) {
          ctx.logger.warn("gsc-health: no rows to write");
          return { written: 0, ...next };
        }
        await ctx.db
          .insertInto("metrics")
          .values(
            metricsRows.map((r) => ({
              ...r,
              value: String(r.value),
              dimensions: JSON.stringify(r.dimensions),
            }))
          )
          .onConflict((oc) =>
            oc
              .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
              .doUpdateSet((eb) => ({ value: eb.ref("excluded.value"), observed_at: new Date() }))
          )
          .execute();
        return { written: metricsRows.length, ...next };
      },
    },
    {
      name: "fetch_breakdown",
      run: async (ctx: StepContext, input: { runId: string; siteUrl?: string; today?: string }) => {
        const gsc = ctx.clients.gsc;
        // The daily totals are already saved. Without what this step needs it says why and stops, and the
        // result says "skipped": it never looks like a window that was fetched and came back empty.
        if (!gsc?.fetchTopQueries || !gsc.fetchTopPages || !input.siteUrl || !input.today) {
          ctx.logger.warn("gsc-health: top searches and pages not fetched", { hasClient: !!gsc?.fetchTopQueries && !!gsc?.fetchTopPages, hasSite: !!input.siteUrl });
          return { skipped: true as const, runId: input.runId };
        }
        const window = breakdownWindow(input.today);
        const queries = await gsc.fetchTopQueries(input.siteUrl, window, BREAKDOWN_LIMIT);
        const pages = await gsc.fetchTopPages(input.siteUrl, window, BREAKDOWN_LIMIT);
        ctx.logger.info("gsc-health: fetched top searches and pages", { queries: queries.length, pages: pages.length, ...window });
        return { skipped: false as const, runId: input.runId, queries, pages, window };
      },
    },
    {
      name: "write_breakdown",
      run: async (ctx: StepContext, input: { skipped: true; runId: string } | ({ skipped: false; runId: string } & Breakdown)) => {
        if (input.skipped) return { written: 0, skipped: true };
        const rows = toBreakdownRows(input, { tenantId: ctx.tenantId, taskId: "gsc-health", runId: input.runId });
        if (rows.length === 0) return { written: 0, skipped: false };
        await ctx.db
          .insertInto("metrics")
          .values(rows.map((r) => ({ ...r, value: String(r.value), dimensions: JSON.stringify(r.dimensions) })))
          .onConflict((oc) =>
            oc
              .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
              // Clicks and position travel in `dimensions`, so a re-run must replace them along with the value.
              .doUpdateSet((eb) => ({ value: eb.ref("excluded.value"), dimensions: eb.ref("excluded.dimensions"), observed_at: new Date() }))
          )
          .execute();
        return { written: rows.length, skipped: false };
      },
    },
  ],
};
