import type { StepContext, TaskModule } from "../types.js";

export interface BacklinkAuditStepInput {
  target: string;
  runId: string;
  competitorDomains?: string[];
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

        let touchedIds: string[] = [];

        if (backlinksSpamScore >= 30) {
          const findingType = "toxic_backlink_profile";
          const detailStr = JSON.stringify({ rank, backlinks, referringDomains, backlinksSpamScore });
          const entityUrl = input.target;

          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "backlink-audit")
            .where("finding_type", "=", findingType)
            .where("entity_url", "=", entityUrl)
            .where("resolved_at", "is", null)
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: now,
                detail: detailStr,
                run_id: input.runId,
                severity: "warning",
              })
              .where("id", "=", existing.id)
              .execute();
            touchedIds.push(existing.id);
          } else {
            const inserted = await ctx.db
              .insertInto("findings")
              .values({
                tenant_id: ctx.tenantId,
                task_id: "backlink-audit",
                run_id: input.runId,
                finding_type: findingType,
                severity: "warning",
                entity_url: entityUrl,
                detail: detailStr,
                first_seen_at: now,
                last_seen_at: now,
              })
              .returning("id")
              .executeTakeFirst();
            if (inserted) {
              touchedIds.push(inserted.id);
            }
          }
          findingsWritten = 1;
        }

        let resolveQuery = ctx.db
          .updateTable("findings")
          .set({ resolved_at: new Date() })
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "backlink-audit")
          .where("finding_type", "=", "toxic_backlink_profile")
          .where("resolved_at", "is", null);

        if (touchedIds.length > 0) {
          resolveQuery = resolveQuery.where("id", "not in", touchedIds);
        }
        await resolveQuery.execute();

        return {
          metricsWritten: 1,
          findingsWritten,
          costUsd: result.costUsd,
        };
      },
    },
    {
      name: "gap-analysis",
      run: async (ctx: StepContext, input: BacklinkAuditStepInput) => {
        const competitors = input.competitorDomains || [];
        const findingType = "backlink_gap_opportunity";

        if (competitors.length === 0) {
          await ctx.db
            .updateTable("findings")
            .set({ resolved_at: new Date() })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "backlink-audit")
            .where("finding_type", "=", findingType)
            .where("resolved_at", "is", null)
            .execute();

          return {
            findingsWritten: 0,
            costUsd: 0,
          };
        }

        if (!ctx.clients.dataforseo) {
          throw new Error(
            "backlink-audit: dataforseo client is not configured on ctx.clients.dataforseo"
          );
        }

        let ownDomain: string;
        try {
          ownDomain = new URL(input.target).hostname;
        } catch {
          ownDomain = input.target;
        }

        const result = await ctx.clients.dataforseo.fetchBacklinkGap(
          competitors,
          [ownDomain]
        );
        await ctx.usage.record("dataforseo", result.costUsd);

        const now = new Date();
        let findingsWritten = 0;
        const touchedIds: string[] = [];

        for (const item of result.data) {
          if (!item.domain) continue;

          const detailStr = JSON.stringify({
            rank: item.rank,
            backlinks: item.backlinks,
            referringDomains: item.referringDomains,
            targetIntersection: item.targetIntersection,
          });
          const entityUrl = item.domain;

          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "backlink-audit")
            .where("finding_type", "=", findingType)
            .where("entity_url", "=", entityUrl)
            .where("resolved_at", "is", null)
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: now,
                detail: detailStr,
                run_id: input.runId,
                severity: "info",
              })
              .where("id", "=", existing.id)
              .execute();
            touchedIds.push(existing.id);
          } else {
            const inserted = await ctx.db
              .insertInto("findings")
              .values({
                tenant_id: ctx.tenantId,
                task_id: "backlink-audit",
                run_id: input.runId,
                finding_type: findingType,
                severity: "info",
                entity_url: entityUrl,
                detail: detailStr,
                first_seen_at: now,
                last_seen_at: now,
              })
              .returning("id")
              .executeTakeFirst();
            if (inserted) {
              touchedIds.push(inserted.id);
            }
          }
          findingsWritten++;
        }

        let resolveQuery = ctx.db
          .updateTable("findings")
          .set({ resolved_at: new Date() })
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "backlink-audit")
          .where("finding_type", "=", findingType)
          .where("resolved_at", "is", null);

        if (touchedIds.length > 0) {
          resolveQuery = resolveQuery.where("id", "not in", touchedIds);
        }
        await resolveQuery.execute();

        return {
          findingsWritten,
          costUsd: result.costUsd,
        };
      },
    },
  ],
};
