import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";

export interface InternalLinkingRemediationInput {
  runId: string;
}

export const internalLinkingRemediationTask: TaskModule = {
  taskId: "internal-linking-remediation",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: InternalLinkingRemediationInput) => {
        const unresolvedFindings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "internal-linking-audit")
          .where("finding_type", "in", ["broken_internal_link", "unreachable_internal_link"])
          .where("resolved_at", "is", null)
          .select(["id", "entity_url", "finding_type", "severity", "detail"])
          .execute();

        if (unresolvedFindings.length === 0) {
          ctx.logger.info("internal-linking-remediation: no unresolved internal-linking findings found");
          return { skipped: true };
        }

        const findingsToPrompt = unresolvedFindings.map(f => {
          let detailObj = typeof f.detail === 'string' ? JSON.parse(f.detail) : f.detail;
          return {
            entity_url: f.entity_url,
            finding_type: f.finding_type,
            severity: f.severity,
            links: detailObj?.links || []
          };
        });

        const promptBase = `Provide concrete diagnostic and remediation guidance for the following internal linking issues found on the site.

IMPORTANT: Do not attempt to guess or fabricate what a broken link's correct replacement URL should be, as you do not have access to the site's full URL structure. Instead, provide concrete diagnostic guidance based on common causes (e.g., target page moved without redirect, trailing slash mismatch, typo, deleted target) and concrete recommended next steps (e.g., check redirect map, verify URL manually, remove link if target is gone). Ground your recommendations in the specific status codes (if provided) or link counts.

Group your guidance sensibly by entity_url.

Findings:
${JSON.stringify(findingsToPrompt, null, 2)}`;

        return { skipped: false, runId: input.runId, promptBase };
      }
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: any) => {
        if (input.skipped) {
          return { skipped: true };
        }

        if (!ctx.clients.llm) {
          throw new Error("internal-linking-remediation: llm client is not configured on ctx.clients.llm");
        }

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "internal_linking_remediation");
        const finalPrompt = styleContext ? `${styleContext}\n\n${input.promptBase}` : input.promptBase;

        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });
        
        const today = new Date().toISOString().split("T")[0];
        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";

        await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "internal_linking_remediation",
            period_start: today,
            period_end: today,
            storage_ref: "inline",
            content: draftResult.content.trim(),
            status: status,
            attempt_count: draftResult.attempts,
            lint_output: draftResult.lintOutput || null,
          })
          .execute();

        ctx.logger.info("internal-linking-remediation: completed drafting", { runId: input.runId });
        return { written: 1 };
      }
    }
  ]
};
