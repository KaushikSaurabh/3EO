import type { StepContext, TaskModule } from "../types.js";
import { sql } from "kysely";
import { toFindingsRows, toVisibilityMetrics } from "./helpers.js";

export interface AiCitationTrackingStepInput {
  platforms: string[];
  prompts: string[];
  siteDomain: string;
  competitorDomains: string[];
  brandNames: string[];
  runId: string;
}

export const aiCitationTrackingTask: TaskModule = {
  taskId: "ai-citation-tracking",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: AiCitationTrackingStepInput) => {
        if (!ctx.clients.cdpCapture) {
          throw new Error("Client 'cdpCapture' is not configured on ctx.clients");
        }

        const captures = [];

        for (const platform of input.platforms) {
          for (const prompt of input.prompts) {
            try {
              const result = await ctx.clients.cdpCapture.run(platform, prompt, { webSearch: true });
              captures.push({ platform, prompt, result });
            } catch (err) {
              captures.push({ platform, prompt, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }

        ctx.logger.info("ai-citation-tracking: fetch complete", {
          platforms: input.platforms.length,
          prompts: input.prompts.length,
          captures: captures.length
        });

        return {
          captures,
          siteDomain: input.siteDomain,
          competitorDomains: input.competitorDomains,
          brandNames: input.brandNames,
          runId: input.runId
        };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { captures: any[]; siteDomain: string; competitorDomains: string[]; brandNames: string[]; runId: string }) => {
        const findingsRows = await toFindingsRows(input.captures, {
          tenantId: ctx.tenantId,
          taskId: "ai-citation-tracking",
          runId: input.runId,
          db: ctx.db
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("ai-citation-tracking: no findings to write");
          return { processed: 0, updated: 0, inserted: 0 };
        }

        let updatedCount = 0;
        let insertedCount = 0;

        for (const finding of findingsRows) {
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-citation-tracking")
            .where("finding_type", "=", finding.finding_type)
            .where("entity_url", "=", finding.entity_url)
            .where("resolved_at", "is", null)
            // Incorporate Kysely detail check to separate different platforms/prompts on the same page
            .where(
              sql`detail->>'platform'`, "=", finding.detail.platform
            )
            .where(
              sql`detail->>'prompt'`, "=", finding.detail.prompt
            )
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: new Date(),
                detail: JSON.stringify(finding.detail),
                run_id: finding.run_id,
                severity: finding.severity,
              })
              .where("id", "=", existing.id)
              .execute();
            updatedCount++;
          } else {
            await ctx.db
              .insertInto("findings")
              .values({
                tenant_id: finding.tenant_id,
                task_id: finding.task_id,
                run_id: finding.run_id,
                finding_type: finding.finding_type,
                severity: finding.severity,
                entity_url: finding.entity_url,
                detail: JSON.stringify(finding.detail),
                first_seen_at: new Date(),
                last_seen_at: new Date(),
              })
              .execute();
            insertedCount++;
          }
        }

        ctx.logger.info("ai-citation-tracking: findings written", {
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        });

        return {
          ...input,
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        };
      },
    },
    {
      name: "rollup",
      run: async (ctx: StepContext, input: { captures: any[]; siteDomain: string; competitorDomains: string[]; brandNames: string[]; runId: string }) => {
        const periodDate = new Date().toISOString().slice(0, 10);
        const metricsRows = toVisibilityMetrics(
          input.captures,
          input.siteDomain,
          input.competitorDomains,
          input.brandNames,
          {
            tenantId: ctx.tenantId,
            taskId: "ai-citation-tracking",
            runId: input.runId,
            periodDate,
          }
        );

        if (metricsRows.length === 0) {
          ctx.logger.info("ai-citation-tracking: no metrics to write");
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
              .doUpdateSet((eb) => ({
                value: eb.ref("excluded.value"),
                observed_at: new Date(),
              }))
          )
          .execute();

        ctx.logger.info("ai-citation-tracking: metrics rollup complete", {
          written: metricsRows.length
        });

        return { written: metricsRows.length };
      }
    }
  ],
};
