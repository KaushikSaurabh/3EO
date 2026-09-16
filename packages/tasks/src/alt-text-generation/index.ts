import type { StepContext, TaskModule } from "../types.js";

export interface AltTextGenerationInput {
  runId: string;
}

export const altTextGenerationTask: TaskModule = {
  taskId: "alt-text-generation",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: AltTextGenerationInput) => {
        const unresolvedFindings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "image-alt-audit")
          .where("finding_type", "=", "missing_alt_text")
          .where("resolved_at", "is", null)
          .select(["id", "entity_url", "detail"])
          .execute();

        if (unresolvedFindings.length === 0) {
          ctx.logger.info("alt-text-generation: no unresolved missing_alt_text findings found");
          return { skipped: true, images: [], runId: input.runId };
        }

        const images: Array<{ entityUrl: string; resolvedUrl: string }> = [];

        for (const finding of unresolvedFindings) {
          const detail = typeof finding.detail === "string" ? JSON.parse(finding.detail) : finding.detail;
          if (!detail || !detail.src || !finding.entity_url) continue;

          try {
            if (detail.src.startsWith("data:")) {
              throw new Error("Skipping data URI");
            }
            const resolvedUrl = new URL(detail.src, finding.entity_url as string).toString();
            images.push({ entityUrl: finding.entity_url as string, resolvedUrl });
          } catch (err) {
            ctx.logger.warn("alt-text-generation: failed to resolve image URL", {
              src: detail.src,
              entityUrl: finding.entity_url,
              error: String(err),
            });
            continue;
          }
        }

        ctx.logger.info("alt-text-generation: gathered images for generation", { count: images.length });
        return { skipped: images.length === 0, images, runId: input.runId };
      },
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { skipped: boolean; images: Array<{ entityUrl: string; resolvedUrl: string }>; runId: string }) => {
        if (input.skipped || !input.images || input.images.length === 0) {
          return { written: 0 };
        }

        if (!ctx.clients.llm) {
          throw new Error("alt-text-generation: llm client is not configured on ctx.clients.llm");
        }

        let written = 0;
        const today = new Date().toISOString().split("T")[0];
        const instructions = "generate a concise, factual, one-sentence alt-text description for accessibility/screen-reader purposes; describe only what is visibly in the image; no \"image of\" or \"picture of\" prefix; no marketing language";

        for (const img of input.images) {
          try {
            if (!ctx.clients.llm.describeImage) {
              throw new Error("alt-text-generation: LLM client does not support describeImage");
            }

            const draftResult = await ctx.clients.llm.describeImage(img.resolvedUrl, instructions);
            const content = draftResult.content.trim();

            await ctx.db
              .insertInto("artifacts")
              .values({
                tenant_id: ctx.tenantId,
                run_id: input.runId,
                kind: "image_alt_text",
                period_start: today,
                period_end: today,
                storage_ref: JSON.stringify({ entityUrl: img.entityUrl, imageSrc: img.resolvedUrl }),
                content: content,
                status: "pending_review",
                attempt_count: 1,
                lint_output: null,
              })
              .execute();

            written++;
          } catch (err) {
            ctx.logger.warn("alt-text-generation: failed to generate alt text for image", {
              resolvedUrl: img.resolvedUrl,
              error: String(err),
            });
          }
        }

        ctx.logger.info("alt-text-generation: completed generation", { written });
        return { written };
      }
    }
  ]
};
