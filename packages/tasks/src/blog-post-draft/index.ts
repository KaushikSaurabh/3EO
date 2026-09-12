import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";

export interface BlogPostDraftInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export function composePromptBrief(
  findings: Array<{ finding_type: string; severity: string; detail: any }>,
  metrics: Array<{ metric_key: string; value: string | number; period_date: string }>
): string {
  let brief = "Context for Blog Post Draft:\n\n";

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

  brief += "Please draft a technical SEO and performance blog post addressing the above observations.";
  return brief;
}

export const blogPostDraftTask: TaskModule = {
  taskId: "blog-post-draft",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: BlogPostDraftInput) => {
        const { periodStart, periodEnd } = input;

        // Bounded - this is context for a draft, not a full export.
        const findings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("first_seen_at", ">=", new Date(periodStart))
          .select(["finding_type", "severity", "detail"])
          .limit(20)
          .execute();

        const metrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", periodStart)
          .where("period_date", "<=", periodEnd)
          .select(["metric_key", "value", "period_date"])
          .limit(20)
          .execute();

        const brief = composePromptBrief(findings, metrics);
        ctx.logger.info("blog-post-draft: gathered context", { findingsCount: findings.length, metricsCount: metrics.length });

        return { prompt: brief, ...input };
      },
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { prompt: string; runId: string; periodStart: string; periodEnd: string }) => {
        if (!ctx.clients.llm) {
          throw new Error("blog-post-draft: llm client is not configured on ctx.clients.llm");
        }

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "blog_post_draft");
        const finalPrompt = styleContext ? styleContext + input.prompt : input.prompt;
        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt);

        // PRD.md: a lint-clean draft is pending_review; a draft that failed
        // the gate after capped retries is lint_failed, surfaced to a human
        // with attempt count and lint output persisted - not silently shipped
        // and not silently dropped.
        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";

        // `storage_ref` is NOT NULL from 0002_artifacts.sql; content is the
        // real payload (inline in the row, no blob storage yet at POC scale).
        const storageRef = "inline";

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "blog_post_draft",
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

        ctx.logger.info("blog-post-draft: written artifact", { artifactId: artifact.id, status });

        return { artifactId: artifact.id, status, attempt_count: draftResult.attempts };
      }
    }
  ]
};
