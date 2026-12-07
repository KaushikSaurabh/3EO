import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";

export interface DirectAnswerOptimizationInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export function composePromptBrief(
  findings: Array<{ finding_type: string; severity: string; detail: any }>
): string {
  let brief = `Draft a direct-answer / FAQ content suggestion based on the following real issues and queries.

## Formatting Rules:
- The output MUST include exactly one H2 section titled "Frequently Asked Questions".
- Under this H2, each question MUST be an H3, starting with "Q: " (e.g., "### Q: What is X?").
- Each answer must be 30-50 words.
- Base questions ON the provided findings ONLY. Never invent or fabricate questions that aren't tied to these specific findings.

## Writing Rules (Non-negotiable):
- Do NOT use an em-dash (—) anywhere. Use an en-dash (–) only for ranges.
- Do NOT use any of the following banned vocabulary: delve, tapestry, testament to, underscore, pivotal, boasts, nestled, vibrant, foster, showcasing, highlighting, leverage, crucial, seamless, robust, game-changer, realm, navigating, landscape, multifaceted, nuanced, intricate, elevate, embark, unlock, harness, bustling, meticulous.
- Do NOT start sentences with "Moreover", "Furthermore", or "Additionally".
- Do NOT use negative parallelism ("not just X, but Y", "not A, it's B").
- Keep copula-openers ("It is", "That is", "There are") to 3 or fewer across the whole piece.

Recent Findings for Context:
`;

  if (findings.length > 0) {
    for (const f of findings) {
      brief += `- [${f.severity.toUpperCase()}] ${f.finding_type}: ${JSON.stringify(f.detail)}\n`;
    }
  } else {
    brief += "- (No recent findings to base questions on. Please output an empty FAQ structure.)\n";
  }

  return brief;
}

export const directAnswerOptimizationTask: TaskModule = {
  taskId: "direct-answer-optimization",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: DirectAnswerOptimizationInput) => {
        const { periodStart } = input;

        const findings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("first_seen_at", ">=", new Date(periodStart))
          .select(["finding_type", "severity", "detail"])
          .limit(30)
          .execute();

        const brief = composePromptBrief(findings);
        ctx.logger.info("direct-answer-optimization: gathered context", { findingsCount: findings.length });

        return { prompt: brief, ...input };
      },
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { prompt: string; runId: string; periodStart: string; periodEnd: string }) => {
        if (!ctx.clients.llm) {
          throw new Error("direct-answer-optimization: llm client is not configured on ctx.clients.llm");
        }

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "direct_answer_suggestions");
        const finalPrompt = styleContext ? styleContext + input.prompt : input.prompt;
        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });

        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";
        const storageRef = "inline";

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "direct_answer_suggestions",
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

        ctx.logger.info("direct-answer-optimization: written artifact", { artifactId: artifact.id, status });

        return { artifactId: artifact.id, status, attempt_count: draftResult.attempts };
      }
    }
  ]
};
