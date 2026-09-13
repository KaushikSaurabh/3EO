import type { StepContext, TaskModule, KeywordVolume } from "../types.js";

export interface KeywordResearchInput {
  keywords: string[];
  locationCode: number;
  languageCode: string;
  runId: string;
}

export function toMetricsRows(
  data: KeywordVolume[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  const periodDate = new Date().toISOString().slice(0, 10);
  const common = {
    tenant_id: ctx.tenantId,
    task_id: ctx.taskId,
    run_id: ctx.runId,
    period_date: periodDate,
  };

  return data.map((kv) => ({
    ...common,
    metric_key: "keyword_search_volume",
    value: String(kv.searchVolume),
    dimensions: JSON.stringify({
      keyword: kv.keyword,
      competition: kv.competition,
      cpc: kv.cpc,
    }),
    // Was hardcoded to the literal string "none" for every row - since
    // metric_key/period_date are also identical across a whole batch, that
    // made every keyword in one fetch collide on the same ON CONFLICT
    // target. Never caught by this file's own unit tests (never asserted
    // dimensions_hash at all); surfaced immediately against real Postgres
    // with more than one target keyword: "ON CONFLICT DO UPDATE command
    // cannot affect row a second time". Matches the real per-row
    // differentiator every sibling module (rank-tracking,
    // competitor-serp-benchmark) already uses.
    dimensions_hash: kv.keyword,
  }));
}

export function toFindingsRows(
  data: KeywordVolume[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  return data
    .filter((kv) => kv.competition === "LOW" && kv.searchVolume >= 1000)
    .map((kv) => ({
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      finding_type: "keyword_opportunity",
      severity: "info",
      entity_url: null,
      detail: JSON.stringify({
        keyword: kv.keyword,
        searchVolume: kv.searchVolume,
        competition: kv.competition,
        cpc: kv.cpc,
      }),
      first_seen_at: new Date(),
      last_seen_at: new Date(),
    }));
}

export const keywordResearchTask: TaskModule = {
  taskId: "keyword-research",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: KeywordResearchInput) => {
        if (!ctx.clients.dataforseo) {
          throw new Error("keyword-research: dataforseo client is not configured on ctx.clients.dataforseo");
        }

        const { keywords, locationCode, languageCode, runId } = input;

        const result = await ctx.clients.dataforseo.fetchKeywordSearchVolume(
          keywords,
          locationCode,
          languageCode
        );

        await ctx.usage.record("dataforseo", result.costUsd);

        const metricsRows = toMetricsRows(result.data, {
          tenantId: ctx.tenantId,
          taskId: "keyword-research",
          runId,
        });

        let metricsWritten = 0;
        if (metricsRows.length > 0) {
          await ctx.db
            .insertInto("metrics")
            .values(metricsRows)
            .onConflict((oc: any) =>
              oc
                .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
                .doUpdateSet((eb: any) => ({ value: eb.ref("excluded.value"), observed_at: new Date() }))
            )
            .execute();
          metricsWritten = metricsRows.length;
        }

        const findingsRows = toFindingsRows(result.data, {
          tenantId: ctx.tenantId,
          taskId: "keyword-research",
          runId,
        });

        let findingsWritten = 0;
        if (findingsRows.length > 0) {
          await ctx.db
            .insertInto("findings")
            .values(findingsRows)
            .execute();
          findingsWritten = findingsRows.length;
        }

        ctx.logger.info("keyword-research: completed fetch step", {
          metricsWritten,
          findingsWritten,
          costUsd: result.costUsd,
        });

        return {
          metricsWritten,
          findingsWritten,
          costUsd: result.costUsd,
        };
      },
    },
  ],
};
