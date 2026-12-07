import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";
import { sql } from "kysely";

export interface PageSpeedRecommendationsInput {
  runId: string;
}

interface StrategyMetrics {
  strategy: 'mobile' | 'desktop';
  metrics: {
    key: string;
    value: number;
    status: 'good' | 'needs-improvement' | 'poor';
  }[];
}

function evaluateLcp(value: number): 'good' | 'needs-improvement' | 'poor' {
  if (value <= 2500) return 'good';
  if (value <= 4000) return 'needs-improvement';
  return 'poor';
}

function evaluateCls(value: number): 'good' | 'needs-improvement' | 'poor' {
  if (value <= 0.1) return 'good';
  if (value <= 0.25) return 'needs-improvement';
  return 'poor';
}

function evaluateInp(value: number): 'good' | 'needs-improvement' | 'poor' {
  if (value <= 200) return 'good';
  if (value <= 500) return 'needs-improvement';
  return 'poor';
}

function evaluatePerformanceScore(value: number): 'good' | 'needs-improvement' | 'poor' {
  if (value >= 90) return 'good';
  if (value >= 50) return 'needs-improvement';
  return 'poor';
}

export const pageSpeedRecommendationsTask: TaskModule = {
  taskId: "page-speed-recommendations",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: PageSpeedRecommendationsInput) => {
        const metricKeys = ["psi_performance_score", "psi_lcp", "psi_cls", "psi_inp"];
        const strategies: Array<'mobile' | 'desktop'> = ['mobile', 'desktop'];
        const strategyResults: StrategyMetrics[] = [];
        let needsRemediation = false;

        for (const strategy of strategies) {
          const metricsForStrategy: StrategyMetrics['metrics'] = [];
          
          for (const key of metricKeys) {
            // Find most recent metric for this strategy
            // Using Kysely with JSON ->> operator on dimensions.
            // Dimensions is like: {"strategy": "mobile", "source": "field"} or {"strategy": "mobile", "source": "lab"}
            // Priority is field over lab, but for simplicity we just take the most recent observation
            // for this strategy.
            
            const row = await ctx.db
              .selectFrom("metrics")
              .select(["value", "dimensions"])
              .where("tenant_id", "=", ctx.tenantId)
              .where("metric_key", "=", key)
              .where(sql`dimensions->>'strategy'`, "=", strategy)
              .orderBy("observed_at", "desc")
              .limit(1)
              .executeTakeFirst();

            if (row && typeof row.value !== 'undefined') {
              const numericValue = Number(row.value);
              let status: 'good' | 'needs-improvement' | 'poor' = 'good';
              
              if (key === 'psi_lcp') status = evaluateLcp(numericValue);
              else if (key === 'psi_cls') status = evaluateCls(numericValue);
              else if (key === 'psi_inp') status = evaluateInp(numericValue);
              else if (key === 'psi_performance_score') status = evaluatePerformanceScore(numericValue);
              
              if (status !== 'good') {
                needsRemediation = true;
              }
              
              metricsForStrategy.push({
                key,
                value: numericValue,
                status
              });
            }
          }
          
          if (metricsForStrategy.length > 0) {
             strategyResults.push({
               strategy,
               metrics: metricsForStrategy
             });
          }
        }

        if (!needsRemediation) {
          ctx.logger.info("page-speed-recommendations: all CWV metrics are good across all strategies, skipping draft");
          return { needsRemediation: false, strategyResults: [], runId: input.runId };
        }

        ctx.logger.info("page-speed-recommendations: found metrics needing remediation");
        return { needsRemediation: true, strategyResults, runId: input.runId };
      }
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { needsRemediation: boolean; strategyResults: StrategyMetrics[]; runId: string }) => {
        if (!input.needsRemediation || input.strategyResults.length === 0) {
          return { written: 0 };
        }

        if (!ctx.clients.llm) {
          throw new Error("page-speed-recommendations: llm client is not configured on ctx.clients.llm");
        }

        let promptBody = "The following Core Web Vitals and PageSpeed metrics need remediation:\n\n";
        
        for (const sr of input.strategyResults) {
          const problematicMetrics = sr.metrics.filter(m => m.status !== 'good');
          if (problematicMetrics.length > 0) {
            promptBody += `--- Strategy: ${sr.strategy} ---\n`;
            for (const m of problematicMetrics) {
               promptBody += `- ${m.key}: ${m.value} (${m.status})\n`;
            }
            promptBody += "\n";
          }
        }

        promptBody += `Please provide CONCRETE, prioritized technical remediation steps based on these real metrics.
Ground this in real, well-known CWV remediation categories (e.g. image optimization/lazy-loading and dimension attributes for CLS, render-blocking resource elimination and preconnect/preload for LCP, main-thread work reduction for INP).
Do NOT fabricate site-specific claims that the data does not support.`;

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "page_speed_recommendations");
        const finalPrompt = styleContext ? styleContext + "\n" + promptBody : promptBody;

        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });
        
        const today = new Date().toISOString().split("T")[0]!;
        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";

        await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "page_speed_recommendations",
            period_start: today,
            period_end: today,
            storage_ref: "inline",
            content: draftResult.content,
            status: status,
            attempt_count: draftResult.attempts,
            lint_output: draftResult.lintOutput || null,
          })
          .execute();

        ctx.logger.info("page-speed-recommendations: completed drafting", { status });
        
        return { written: 1 };
      }
    }
  ]
};
