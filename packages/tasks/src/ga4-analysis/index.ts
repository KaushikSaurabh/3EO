import type { StepContext, TaskModule, Ga4ReportRow } from "../types.js";

export interface Ga4AnalysisStepInput {
  propertyId: string;
  runId: string;
  periodDates: string[]; // trailing window, e.g. last 5 days
}

export function normalizeGa4Date(dateStr: string): string {
  if (/^\d{8}$/.test(dateStr)) {
    return `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`;
  }
  return dateStr;
}

export function toMetricsRows(
  rows: Ga4ReportRow[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  return rows.flatMap((row) => {
    const dims = {};
    const dimensionsHash = "none";
    const periodDate = normalizeGa4Date(row.date);
    const common = {
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      dimensions: dims,
      dimensions_hash: dimensionsHash,
      period_date: periodDate,
    };
    return [
      { ...common, metric_key: "ga4_sessions", value: row.sessions },
      { ...common, metric_key: "ga4_active_users", value: row.activeUsers },
      { ...common, metric_key: "ga4_conversions", value: row.conversions },
      { ...common, metric_key: "ga4_engagement_rate", value: row.engagementRate },
    ];
  });
}

export const ga4AnalysisTask: TaskModule = {
  taskId: "ga4-analysis",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: Ga4AnalysisStepInput) => {
        if (!ctx.clients.ga4) {
          throw new Error("ga4-analysis: ga4 client is not configured on ctx.clients.ga4");
        }
        const dates = input.periodDates;
        const rows = await ctx.clients.ga4.fetchAnalytics(input.propertyId, {
          startDate: dates[dates.length - 1] ?? dates[0],
          endDate: dates[0],
        });
        ctx.logger.info("ga4-analysis: fetched analytics", {
          propertyId: input.propertyId,
          rowCount: rows.length,
        });
        return { rows, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { rows: Ga4ReportRow[]; runId: string }) => {
        const metricsRows = toMetricsRows(input.rows, {
          tenantId: ctx.tenantId,
          taskId: "ga4-analysis",
          runId: input.runId,
        });
        if (metricsRows.length === 0) {
          ctx.logger.warn("ga4-analysis: no rows to write");
          return { written: 0 };
        }
        await ctx.db
          .insertInto("metrics")
          .values(metricsRows.map((r) => ({ ...r, value: String(r.value), dimensions: JSON.stringify(r.dimensions) })))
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
