import type { StepContext, TaskModule } from "../types.js";
import { syncSerpFindings, type SerpFailure } from "../serp-findings.js";

export interface RankTrackingInput {
  keywords: string[];
  locationCode: number;
  languageCode: string;
  siteDomain: string;
  runId: string;
}

export interface RankTrackingData {
  keyword: string;
  rankAbsolute: number;
}

export interface RankTrackingFinding {
  keyword: string;
}

export function toMetricsRows(
  data: RankTrackingData[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  const periodDate = new Date().toISOString().slice(0, 10);
  const common = {
    tenant_id: ctx.tenantId,
    task_id: ctx.taskId,
    run_id: ctx.runId,
    period_date: periodDate,
    dimensions_hash: "none",
  };

  return data.map((rt) => {
    // Generate a unique dimensions_hash per keyword, so batch-inserting
    // multiple metrics in the same run/period_date doesn't hit a
    // Postgres ON CONFLICT collision across rows in the excluded array.
    const dimensionsHash = rt.keyword;
    
    return {
      ...common,
      metric_key: "serp_rank_position",
      value: String(rt.rankAbsolute),
      dimensions: JSON.stringify({
        keyword: rt.keyword,
      }),
      dimensions_hash: dimensionsHash,
    };
  });
}

// Extract sleep for testability with fake timers
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const rankTrackingTask: TaskModule = {
  taskId: "rank-tracking",
  steps: [
    {
      name: "track",
      run: async (ctx: StepContext, input: RankTrackingInput) => {
        if (!ctx.clients.dataforseo) {
          throw new Error("rank-tracking: dataforseo client is not configured on ctx.clients.dataforseo");
        }

        const { keywords, locationCode, languageCode, siteDomain, runId } = input;
        const rankData: RankTrackingData[] = [];
        const findingsData: RankTrackingFinding[] = [];
        const failures: SerpFailure[] = [];
        let totalCostUsd = 0;

        for (const keyword of keywords) {
          try {
            const postResult = await ctx.clients.dataforseo.postSerpTask(
              keyword,
              locationCode,
              languageCode
            );
            totalCostUsd += postResult.costUsd;
            const taskId = postResult.data;

            let isReady = false;
            const maxAttempts = 12; // 12 * 5s = 60s
            for (let i = 0; i < maxAttempts; i++) {
              await sleep(5000);
              const readyResult = await ctx.clients.dataforseo.isSerpTaskReady(taskId);
              totalCostUsd += readyResult.costUsd;
              if (readyResult.data) {
                isReady = true;
                break;
              }
            }

            if (!isReady) {
              ctx.logger.warn(`rank-tracking: task not ready for keyword "${keyword}" after 60s`, { taskId });
              failures.push({ keyword, reason: "SERP task not ready after 60s" });
              continue; // skip this keyword gracefully
            }

            const getResult = await ctx.clients.dataforseo.getSerpResult(taskId);
            totalCostUsd += getResult.costUsd;
            const items = getResult.data;

            let foundRank: number | undefined;
            for (const item of items) {
              if (item.domain === siteDomain || item.domain.endsWith(`.${siteDomain}`)) {
                foundRank = item.rankAbsolute;
                break;
              }
            }

            if (foundRank !== undefined) {
              rankData.push({
                keyword,
                rankAbsolute: foundRank,
              });
            } else {
              findingsData.push({
                keyword,
              });
            }
          } catch (error: any) {
            failures.push({ keyword, reason: String(error?.message ?? error) });
            ctx.logger.warn(`rank-tracking: failed to process keyword "${keyword}"`, { error: error.message });
          }
        }

        if (totalCostUsd > 0) {
          await ctx.usage.record("dataforseo", totalCostUsd);
        }

        const metricsRows = toMetricsRows(rankData, {
          tenantId: ctx.tenantId,
          taskId: "rank-tracking",
          runId,
        });

        let metricsWritten = 0;
        if (metricsRows.length > 0) {
          await ctx.db
            .insertInto("metrics")
            .values(metricsRows)
            .onConflict((oc) =>
              oc
                .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
                .doUpdateSet((eb) => ({
                  value: eb.ref("excluded.value"),
                  observed_at: new Date(),
                }))
            )
            .execute();
          metricsWritten = metricsRows.length;
        }

        const keywordsProcessed = rankData.length + findingsData.length;
        await syncSerpFindings(ctx, "rank-tracking", runId, findingsData, failures, keywordsProcessed);

        ctx.logger.info("rank-tracking: completed track step", {
          metricsWritten,
          keywordsProcessed,
          keywordsFailed: failures.length,
          costUsd: totalCostUsd,
        });

        return {
          metricsWritten,
          keywordsProcessed,
          keywordsFailed: failures.length,
          costUsd: totalCostUsd,
        };
      },
    },
  ],
};
