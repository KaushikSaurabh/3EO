import type { StepContext, TaskModule } from "../types.js";

export interface CompetitorSerpBenchmarkInput {
  keywords: string[];
  locationCode: number;
  languageCode: string;
  siteDomain: string;
  competitorDomains: string[];
  runId: string;
}

export interface MetricRowData {
  metric_key: string;
  value: string;
  dimensions: string;
  dimensions_hash: string;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const competitorSerpBenchmarkTask: TaskModule = {
  taskId: "competitor-serp-benchmark",
  steps: [
    {
      name: "benchmark",
      run: async (ctx: StepContext, input: CompetitorSerpBenchmarkInput) => {
        if (!ctx.clients.dataforseo) {
          throw new Error("competitor-serp-benchmark: dataforseo client is not configured on ctx.clients.dataforseo");
        }

        const { keywords, locationCode, languageCode, siteDomain, competitorDomains, runId } = input;

        let totalCostUsd = 0;

        // Setup data structures to accumulate results
        const allDomains = [siteDomain, ...competitorDomains];
        const rankData: { keyword: string, domain: string, isOwnSite: boolean, rankAbsolute: number }[] = [];
        const findingsData: { keyword: string, domain: string }[] = [];

        // Share of voice: Count how many top 10 positions a domain holds across all keywords
        const top10Counts: Record<string, number> = {};
        for (const domain of allDomains) {
          top10Counts[domain] = 0;
        }

        let processedKeywordsCount = 0;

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
              ctx.logger.warn(`competitor-serp-benchmark: task not ready for keyword "${keyword}" after 60s`, { taskId });
              continue; // skip this keyword gracefully
            }

            const getResult = await ctx.clients.dataforseo.getSerpResult(taskId);
            totalCostUsd += getResult.costUsd;
            const items = getResult.data;

            processedKeywordsCount++;

            // Process rank positions for each tracked domain
            for (const domain of allDomains) {
              const isOwnSite = domain === siteDomain;
              let foundRank: number | undefined;

              for (const item of items) {
                if (item.domain === domain || item.domain.endsWith(`.${domain}`)) {
                  // Only set foundRank once (for the first, i.e., highest, position found)
                  if (foundRank === undefined) {
                    foundRank = item.rankAbsolute;
                  }

                  // For share of voice, count if it's in top 10
                  if (item.rankAbsolute <= 10) {
                    top10Counts[domain]++;
                  }
                }
              }

              if (foundRank !== undefined) {
                rankData.push({
                  keyword,
                  domain,
                  isOwnSite,
                  rankAbsolute: foundRank,
                });
              } else {
                findingsData.push({
                  keyword,
                  domain,
                });
              }
            }
          } catch (error: any) {
            ctx.logger.warn(`competitor-serp-benchmark: failed to process keyword "${keyword}"`, { error: error.message });
          }
        }

        if (totalCostUsd > 0) {
          await ctx.usage.record("dataforseo", totalCostUsd);
        }

        const periodDate = new Date().toISOString().slice(0, 10);
        const common = {
          tenant_id: ctx.tenantId,
          task_id: "competitor-serp-benchmark",
          run_id: runId,
          period_date: periodDate,
        };

        const metricsRows: any[] = [];

        // 1. Add serp_rank_position rows
        for (const data of rankData) {
          // unique dimensions hash for ON CONFLICT constraint
          // Needs to include domain to uniquely identify the metric row since multiple domains are tracked per keyword
          const dimensionsHash = `${data.keyword}-${data.domain}`;

          metricsRows.push({
            ...common,
            metric_key: "serp_rank_position",
            value: String(data.rankAbsolute),
            dimensions: JSON.stringify({
              keyword: data.keyword,
              domain: data.domain,
              isOwnSite: data.isOwnSite
            }),
            dimensions_hash: dimensionsHash,
          });
        }

        // 2. Add serp_share_of_voice rows
        if (processedKeywordsCount > 0) {
          const totalSlots = processedKeywordsCount * 10;
          for (const domain of allDomains) {
            const count = top10Counts[domain] || 0;
            const ratio = count / totalSlots;

            metricsRows.push({
              ...common,
              metric_key: "serp_share_of_voice",
              value: String(ratio),
              dimensions: JSON.stringify({
                domain: domain,
                isOwnSite: domain === siteDomain
              }),
              dimensions_hash: `sov-${domain}`,
            });
          }
        }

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

        if (findingsData.length > 0) {
          const now = new Date();
          const findingRows = findingsData.map((f) => ({
            tenant_id: ctx.tenantId,
            task_id: "competitor-serp-benchmark",
            run_id: runId,
            finding_type: "keyword_not_ranked",
            severity: "info",
            detail: JSON.stringify({ keyword: f.keyword, domain: f.domain }),
            first_seen_at: now,
            last_seen_at: now,
          }));
          await ctx.db
            .insertInto("findings")
            .values(findingRows)
            .execute();
        }

        ctx.logger.info("competitor-serp-benchmark: completed benchmark step", {
          metricsWritten,
          costUsd: totalCostUsd,
        });

        return {
          metricsWritten,
          costUsd: totalCostUsd,
        };
      },
    },
  ],
};
