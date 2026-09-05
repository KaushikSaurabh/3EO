import type { StepContext, TaskModule, PsiResult } from "../types.js";

export interface PsiCwvStepInput {
  url: string;
  runId: string;

  /**
   * What day the data is ABOUT (YYYY-MM-DD).
   * Note: CWV field data (CrUX) is a 28-day rolling window, so period_date
   * represents the "as of" fetch date, not a precise single day's measurement.
   * If omitted, defaults to the current UTC date (YYYY-MM-DD).
   */
  periodDate?: string;

  /**
   * Strategies to run. Defaults to ['mobile', 'desktop'].
   */
  strategies?: Array<"mobile" | "desktop">;
}

/**
 * Turns PsiResult array into metrics table rows.
 *
 * CWV field data (CrUX) is a 28-day rolling window, so treat `period_date` as "as of"
 * the fetch date, not a precise single day's measurement.
 */
export function toMetricsRows(
  results: PsiResult[],
  ctx: { tenantId: string; taskId: string; runId: string; periodDate: string }
) {
  return results.flatMap((res) => {
    const dims = { strategy: res.strategy, source: res.metrics.source };
    const dimensionsHash = `${res.strategy}_${res.metrics.source}`;
    const common = {
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      dimensions: dims,
      dimensions_hash: dimensionsHash,
      period_date: ctx.periodDate,
    };

    const out: Array<{
      tenant_id: string;
      task_id: string;
      run_id: string;
      metric_key: string;
      dimensions: Record<string, string>;
      dimensions_hash: string;
      value: number;
      period_date: string;
    }> = [];

    if (res.metrics.performanceScore !== null) {
      out.push({ ...common, metric_key: "psi_performance_score", value: res.metrics.performanceScore });
    }
    if (res.metrics.lcp !== null) {
      out.push({ ...common, metric_key: "psi_lcp", value: res.metrics.lcp });
    }
    if (res.metrics.cls !== null) {
      out.push({ ...common, metric_key: "psi_cls", value: res.metrics.cls });
    }
    // Prefer INP, fallback to FID if INP is null
    const inpOrFid = res.metrics.inp ?? res.metrics.fid;
    if (inpOrFid !== null) {
      out.push({ ...common, metric_key: "psi_inp", value: inpOrFid });
    }

    return out;
  });
}

export const psiCwvTask: TaskModule = {
  taskId: "psi-cwv",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: PsiCwvStepInput) => {
        if (!ctx.clients.psi) {
          throw new Error("psi-cwv: psi client is not configured on ctx.clients.psi");
        }

        const strategies = input.strategies ?? ["mobile", "desktop"];
        const periodDate = input.periodDate ?? new Date().toISOString().split("T")[0]!;

        const results: PsiResult[] = [];

        for (const strategy of strategies) {
          ctx.logger.info("psi-cwv: fetching PSI scores", { url: input.url, strategy });
          const res = await ctx.clients.psi.runPageSpeed(input.url, strategy);

          // Mobile and desktop are genuinely different real-user populations -
          // CrUX must be queried per strategy (formFactor), not once for the
          // URL as a whole, or both rows would silently get the same
          // all-devices-aggregated field data.
          if (ctx.clients.crux) {
            const formFactor = strategy === "mobile" ? "PHONE" : "DESKTOP";
            try {
              ctx.logger.info("psi-cwv: fetching CrUX field data", { url: input.url, strategy, formFactor });
              const cruxRes = await ctx.clients.crux.queryRecord(input.url, formFactor);
              if (cruxRes) {
                // merge crux fields but keep PSI's performance score (lab)
                res.metrics = {
                  ...cruxRes,
                  performanceScore: res.metrics.performanceScore,
                };
              } else {
                ctx.logger.info("psi-cwv: no CrUX field data for URL", { url: input.url, strategy });
              }
            } catch (err) {
              ctx.logger.warn("psi-cwv: CrUX fetch failed, falling back to PSI field data", {
                strategy,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }

          results.push(res);
        }

        return {
          results,
          runId: input.runId,
          periodDate,
        };
      },
    },
    {
      name: "write",
      run: async (
        ctx: StepContext,
        input: { results: PsiResult[]; runId: string; periodDate: string }
      ) => {
        const metricsRows = toMetricsRows(input.results, {
          tenantId: ctx.tenantId,
          taskId: "psi-cwv",
          runId: input.runId,
          periodDate: input.periodDate,
        });

        if (metricsRows.length === 0) {
          ctx.logger.warn("psi-cwv: no rows to write");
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
