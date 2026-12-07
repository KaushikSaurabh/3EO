import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";

export interface OnPageContentHealthInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export function composePromptBrief(
  findings: Array<{ finding_type: string; severity: string; detail: any }>,
  metrics: Array<{ metric_key: string; value: string | number; period_date: string }>
): string {
  let brief = "Context for On-Page Content Health Triage:\n\n";

  if (findings.length > 0) {
    brief += "Recent Findings:\n";
    for (const f of findings) {
      brief += `- [${f.severity.toUpperCase()}] ${f.finding_type}: ${JSON.stringify(f.detail)}\n`;
    }
    brief += "\n";
  }

  if (metrics.length > 0) {
    brief += "Recent Metrics:\n";
    for (const m of metrics) {
      brief += `- ${m.metric_key} (${m.period_date}): ${m.value}\n`;
    }
    brief += "\n";
  }

  brief += `Please provide a content-health TRIAGE based on the findings and metrics above.
Identify which pages/topics need a full refresh, which need a light edit, and which are fine as-is.
Ground your triage entirely in the provided findings and metrics, not invented pages.

As part of your triage, explicitly score each page for "BLUF (Bottom Line Up Front) density" on a 0-100 scale (not just pass/fail).
Evaluate this by checking whether the first major section directly answers what the content is about.
Look for:
- Direct-answer phrases (e.g., "in short", "tl;dr", "summary", "key takeaways", "bottom line", "the answer is", "here is what").
- Dense formatting in the opening section (e.g., lists, >3 bullet points).
- Immediate substance (first chunk has substantive length, >100 words, before digging into backstory).

NON-NEGOTIABLE CONTENT STANDARDS:
1. No em-dash (—) anywhere. Use en-dash (–) only in numeric/time ranges.
2. No AI-writing tells. Banned vocabulary: delve, tapestry, testament to, underscore, pivotal, boasts, nestled, vibrant, foster, showcasing, highlighting, leverage, crucial, seamless, robust, game-changer, realm, navigating, landscape, multifaceted, nuanced, intricate, elevate, embark, unlock, harness, bustling, meticulous. Do not use moreover/furthermore/additionally as sentence openers. Negative parallelism ("not just X, but Y") is limited to 0-1 max. Copula-opener monotony ("It is", "That is", "There are" to start sentences) is limited to <=3 per piece.
3. Use only figures that appear in the page text you were given or in a source it names - never invent numbers, sources or URLs.
4. Never reveal production methods/tools in client-facing output - describe findings and recommendations, not how the pipeline generated them.`;

  return brief;
}

export const onPageContentHealthTask: TaskModule = {
  taskId: "on-page-content-health",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: OnPageContentHealthInput) => {
        const { periodStart, periodEnd } = input;

        // Bounded - this is context for a draft, not a full export.
        const findings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("first_seen_at", ">=", new Date(periodStart))
          .select(["finding_type", "severity", "detail"])
          .limit(30)
          .execute();

        const metrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", periodStart)
          .where("period_date", "<=", periodEnd)
          .select(["metric_key", "value", "period_date"])
          .limit(30)
          .execute();

        const brief = composePromptBrief(findings, metrics);
        ctx.logger.info("on-page-content-health: gathered context", { findingsCount: findings.length, metricsCount: metrics.length });

        return { prompt: brief, ...input };
      },
    },
    {
      name: "triage",
      run: async (ctx: StepContext, input: { prompt: string; runId: string; periodStart: string; periodEnd: string }) => {
        if (!ctx.clients.llm) {
          throw new Error("on-page-content-health: llm client is not configured on ctx.clients.llm");
        }

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "content_health_triage");
        const finalPrompt = styleContext ? styleContext + input.prompt : input.prompt;
        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });

        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";
        const storageRef = "inline";

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "content_health_triage",
            period_start: input.periodStart,
            period_end: input.periodEnd,
            storage_ref: storageRef,
            content: draftResult.content,
            status: status,
            attempt_count: draftResult.attempts,
            lint_output: draftResult.lintOutput,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        ctx.logger.info("on-page-content-health: written artifact", { artifactId: artifact.id, status });

        return { artifactId: artifact.id, status, attempt_count: draftResult.attempts };
      }
    }
  ]
};
