import type { StepContext, TaskModule } from "../types.js";

export interface BacklinkAuditStepInput {
  target: string;
  runId: string;
}

export const backlinkAuditTask: TaskModule = {
  taskId: "backlink-audit",
  steps: [
    {
      name: "audit",
      run: async (ctx: StepContext, input: BacklinkAuditStepInput) => {
        if (!ctx.clients.dataforseo) {
          throw new Error(
            "backlink-audit: dataforseo client is not configured on ctx.clients.dataforseo"
          );
        }

        const result = await ctx.clients.dataforseo.fetchBacklinksSummary(input.target);
        await ctx.usage.record("dataforseo", result.costUsd);

        const { rank, backlinks, backlinksSpamScore, referringDomains } = result.data;
        const now = new Date();
        const periodDate = now.toISOString().slice(0, 10);

        const metricRow = {
          tenant_id: ctx.tenantId,
          task_id: "backlink-audit",
          run_id: input.runId,
          metric_key: "backlinks_summary",
          value: String(backlinks),
          dimensions: JSON.stringify({ rank, referringDomains, backlinksSpamScore }),
          dimensions_hash: "none",
          period_date: periodDate,
          observed_at: now,
        };

        await ctx.db
          .insertInto("metrics")
          .values([metricRow])
          .onConflict((oc) =>
            oc
              .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
              .doUpdateSet((eb) => ({
                value: eb.ref("excluded.value"),
                observed_at: new Date(),
              }))
          )
          .execute();

        let findingsWritten = 0;

        if (backlinksSpamScore >= 30) {
          const findingRow = {
            tenant_id: ctx.tenantId,
            task_id: "backlink-audit",
            run_id: input.runId,
            finding_type: "toxic_backlink_profile",
            severity: "warning" as const,
            entity_url: input.target,
            detail: JSON.stringify({ rank, backlinks, referringDomains, backlinksSpamScore }),
            first_seen_at: now,
            last_seen_at: now,
          };

          await ctx.db
            .insertInto("findings")
            .values([findingRow])
            .execute();

          findingsWritten = 1;
        }

        return {
          metricsWritten: 1,
          findingsWritten,
          costUsd: result.costUsd,
        };
      },
    },
  ],
};
