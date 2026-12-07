import type { StepContext, TaskModule } from "../types.js";

export interface BacklinkListStepInput {
  target: string;
  limit?: number;
  runId: string;
}

export const backlinkListTask: TaskModule = {
  taskId: "backlink-list",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: BacklinkListStepInput) => {
        if (!ctx.clients.dataforseo) {
          throw new Error(
            "backlink-list: dataforseo client is not configured on ctx.clients.dataforseo"
          );
        }

        const result = await ctx.clients.dataforseo.fetchBacklinksList(
          input.target,
          input.limit ?? 100
        );

        await ctx.usage.record("dataforseo", result.costUsd);

        const now = new Date();
        const periodStart = now.toISOString().slice(0, 10);
        const periodEnd = periodStart;

        const storageRef = JSON.stringify({
          target: input.target,
          fetchedAt: now.toISOString(),
          // True unless the DataForSEO client is confirmed live: sandbox returns dummy links, and the
          // Studio page labels such a list as sample data so nobody acts on it.
          sample: ctx.clients.dataforseo?.sandbox !== false,
          items: result.data,
        });

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "backlink_list",
            period_start: periodStart,
            period_end: periodEnd,
            storage_ref: storageRef,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        ctx.logger.info("backlink-list: written artifact", { artifactId: artifact.id });

        return { artifactId: artifact.id, costUsd: result.costUsd };
      },
    },
  ],
};
