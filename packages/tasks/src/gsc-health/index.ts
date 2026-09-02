import type { StepContext, TaskModule, GscSearchAnalyticsRow } from "../types.js";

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
        return { rows, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { rows: GscSearchAnalyticsRow[]; runId: string }) => {
        const metricsRows = toMetricsRows(input.rows, {
          tenantId: ctx.tenantId,
          taskId: "gsc-health",
          runId: input.runId,
        });
        if (metricsRows.length === 0) {
          ctx.logger.warn("gsc-health: no rows to write");
          return { written: 0 };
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
        return { written: metricsRows.length };
      },
    },
  ],
};
