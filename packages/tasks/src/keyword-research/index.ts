import { sql } from "kysely";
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

  // DataForSEO legitimately returns search_volume: null for keywords with
  // no volume data (low-traffic/long-tail terms) - a common, not edge,
  // case. String(null) -> the literal "null", which metrics.value
  // NUMERIC(20,6) rejects with "invalid input syntax for type numeric",
  // failing the whole batch insert. Same bug class as rank-tracking's
  // "not_ranked" (fixed in #61) - skip the numeric row for these keywords
  // rather than force a non-numeric value into a numeric column.
  return data
    .filter((kv) => kv.searchVolume !== null && kv.searchVolume !== undefined)
    .map((kv) => ({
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
    .filter((kv) => kv.competition === "LOW" && kv.searchVolume !== null && kv.searchVolume >= 1000)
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
            .onConflict((oc) =>
              oc
                .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
                .doUpdateSet((eb) => ({ value: eb.ref("excluded.value"), observed_at: new Date() }))
            )
            .execute();
          metricsWritten = metricsRows.length;
        }

        const findingsRows = toFindingsRows(result.data, {
          tenantId: ctx.tenantId,
          taskId: "keyword-research",
          runId,
        });

        // SELECT-then-upsert keyed on detail->>'keyword' (entity_url is
        // always null for this module - a keyword isn't a URL) - same
        // pattern as gsc-technical-health/ai-citation-tracking. Was a
        // blind insert every run: the same recurring opportunity kept
        // piling up a fresh row daily forever, and nothing was ever
        // resolved when a keyword stopped qualifying.
        let updatedCount = 0;
        let insertedCount = 0;
        const touchedIds: string[] = [];
        for (const finding of findingsRows) {
          const detail = JSON.parse(finding.detail) as { keyword: string };
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "keyword-research")
            .where("finding_type", "=", finding.finding_type)
            .where("resolved_at", "is", null)
            .where(sql`detail->>'keyword'`, "=", detail.keyword)
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({ last_seen_at: new Date(), detail: finding.detail, run_id: finding.run_id })
              .where("id", "=", existing.id)
              .execute();
            updatedCount++;
            touchedIds.push(existing.id);
          } else {
            const inserted = await ctx.db
              .insertInto("findings")
              .values(finding)
              .returning("id")
              .executeTakeFirstOrThrow();
            insertedCount++;
            touchedIds.push(inserted.id);
          }
        }
        const findingsWritten = updatedCount + insertedCount;

        // Resolve any previously-open keyword_opportunity finding that
        // didn't reappear this run (the keyword no longer qualifies, or
        // wasn't part of this batch's keyword list).
        let resolvedCount = 0;
        const resolveQuery = ctx.db
          .updateTable("findings")
          .set({ resolved_at: new Date() })
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "keyword-research")
          .where("finding_type", "=", "keyword_opportunity")
          .where("resolved_at", "is", null);
        const resolveResult = await (
          touchedIds.length > 0
            ? resolveQuery.where("id", "not in", touchedIds)
            : resolveQuery
        ).executeTakeFirst();
        resolvedCount = Number(resolveResult.numUpdatedRows ?? 0);

        ctx.logger.info("keyword-research: completed fetch step", {
          metricsWritten,
          findingsWritten,
          findingsUpdated: updatedCount,
          findingsInserted: insertedCount,
          findingsResolved: resolvedCount,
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
