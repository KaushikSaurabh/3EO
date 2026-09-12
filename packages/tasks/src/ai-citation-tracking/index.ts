import type { StepContext, TaskModule, BrandAnalytics } from "../types.js";

export interface AiCitationTrackingStepInput {
  brandId: string;
  runId: string;
}

export function toMetricsRows(
  analytics: BrandAnalytics,
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  // analytics.range.end is Elmo's real field (DateRange.start/end per its
  // own OpenAPI spec) - the original endDate here would have been
  // undefined against the real API and thrown on the next line.
  const periodDate = new Date(analytics.range.end).toISOString().split("T")[0];
  const common = {
    tenant_id: ctx.tenantId,
    task_id: ctx.taskId,
    run_id: ctx.runId,
    period_date: periodDate,
  };

  const rows: any[] = [];

  if (analytics.visibility.current !== null) {
    rows.push({
      ...common,
      metric_key: "ai_citation_visibility",
      dimensions: {},
      dimensions_hash: "none",
      value: analytics.visibility.current
    });
  }

  if (analytics.shareOfVoice.brand !== null) {
    rows.push({
      ...common,
      metric_key: "ai_citation_share_of_voice",
      dimensions: {},
      dimensions_hash: "none",
      value: analytics.shareOfVoice.brand
    });
  }

  for (const model of analytics.models) {
    if (model.visibility !== null) {
      rows.push({
        ...common,
        metric_key: "ai_citation_visibility_by_model",
        dimensions: { model: model.model },
        dimensions_hash: model.model,
        value: model.visibility
      });
    }
  }

  return rows;
}

export const aiCitationTrackingTask: TaskModule = {
  taskId: "ai-citation-tracking",
  steps: [
    {
      name: "fetch-and-write",
      run: async (ctx: StepContext, input: AiCitationTrackingStepInput) => {
        if (!ctx.clients.elmo) {
          throw new Error("Client 'elmo' is not configured on ctx.clients");
        }

        const analytics = await ctx.clients.elmo.getBrandAnalytics(input.brandId);

        const metricsRows = toMetricsRows(analytics, {
          tenantId: ctx.tenantId,
          taskId: "ai-citation-tracking",
          runId: input.runId,
        });

        if (metricsRows.length === 0) {
          ctx.logger.warn("ai-citation-tracking: no metrics rows generated (null visibility)");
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

        ctx.logger.info("ai-citation-tracking: completed", { brandId: input.brandId, written: metricsRows.length });
        
        return { written: metricsRows.length };
      },
    },
  ],
};
