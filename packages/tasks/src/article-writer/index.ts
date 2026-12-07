import { parseList } from "@3eo/db/src/property-lists.js";
import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";
import { lintContentStructure } from "@3eo/integrations";

// Turns a person's article requests (article_requests rows made in Studio) into draft artifacts.
// Runs on every tick (hourly cadence): the web app never runs a task itself, it only records the request.

export interface ArticleWriterInput {
  runId: string;
}

/** At most this many requests are written per run, so one run stays within the CI job's time budget. */
export const MAX_PER_RUN = 3;
/** A request claimed ("generating") longer ago than this is assumed orphaned by a crashed run and re-queued. */
export const STALE_CLAIM_MINUTES = 60;

export function composeArticlePrompt(args: { topic: string; brandName: string | null; siteDomain: string | null }): string {
  const publication = args.brandName ? `${args.brandName}${args.siteDomain ? ` (${args.siteDomain})` : ""}` : args.siteDomain ?? "the publication";
  return [
    `Write a complete article for ${publication} on this topic:`,
    `"${args.topic}"`,
    "",
    "Structure (every point is required):",
    "- One title as the single H1. Use real H2 and H3 headings, and phrase every subheading as a question a reader would ask.",
    "- Open with a short definition or direct answer, two or three sentences, before any background.",
    "- Each section has at least two paragraphs and about 120 words or more. Cut a section rather than pad it.",
    "- End the body with one conclusion paragraph of 100 words or fewer.",
    "- Then a section titled \"Frequently Asked Questions\": one H3 per question, each starting \"Q:\", each answer 30 to 50 words.",
    "- Total length 1,200 to 1,800 words. Do not stretch a narrow topic to reach a number.",
    "",
    "Facts (you have no web access, so be strict):",
    "- State no statistic, date, quote or named finding unless you can attribute it to a named source and year in the sentence.",
    "- When a claim matters but you cannot source it, write it plainly and add [CHECK] straight after it. A human reviewer will verify every [CHECK] before this is approved.",
    "- Never invent facts about the publication itself.",
    "",
    "Writing: plain, concrete sentences. Mix short and long sentences. Do not mention these instructions or that you are an AI.",
  ].join("\n");
}

export function repairPrompt(original: string, draft: string, violations: string[]): string {
  return [
    original,
    "",
    "A first draft was written but it broke these structure rules:",
    ...violations.slice(0, 15).map((v) => `- ${v}`),
    "",
    "Rewrite the complete article so every rule above is met. Keep the facts and the [CHECK] markers. Here is the first draft:",
    "",
    draft,
  ].join("\n");
}

export const articleWriterTask: TaskModule = {
  taskId: "article-writer",
  steps: [
    {
      name: "write",
      run: async (ctx: StepContext, _input: ArticleWriterInput) => {
        if (!ctx.clients.llm) {
          throw new Error("article-writer: llm client is not configured on ctx.clients.llm");
        }
        const llm = ctx.clients.llm;

        // 1. A claim older than the stale window belongs to a run that died: put it back in the queue.
        await ctx.db
          .updateTable("article_requests")
          .set({ status: "requested", started_at: null })
          .where("tenant_id", "=", ctx.tenantId)
          .where("status", "=", "generating")
          .where("started_at", "<", new Date(Date.now() - STALE_CLAIM_MINUTES * 60_000))
          .execute();

        // 2. Oldest first.
        const queued = await ctx.db
          .selectFrom("article_requests")
          .select(["id", "topic"])
          .where("tenant_id", "=", ctx.tenantId)
          .where("status", "=", "requested")
          .orderBy("requested_at", "asc")
          .limit(MAX_PER_RUN)
          .execute();
        if (queued.length === 0) return { processed: 0, done: 0, failed: 0 };

        const props = await ctx.db
          .selectFrom("tenant_properties")
          .select(["provider", "property_type", "property_id"])
          .where("tenant_id", "=", ctx.tenantId)
          .execute();
        const prop = (provider: string, type: string) => props.find((p) => p.provider === provider && p.property_type === type)?.property_id;
        const brandName = parseList(prop("brand", "name") ?? "")[0] ?? null;
        const siteDomain = (() => {
          const url = prop("site", "base_url");
          try { return url ? new URL(url).hostname.replace(/^www\./, "") : null; } catch { return null; }
        })();
        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "blog_post_draft");
        const today = new Date().toISOString().slice(0, 10);

        let done = 0;
        let failed = 0;
        for (const request of queued) {
          // Claim it. The conditional update is the lock: if anything else took it, we get no row and skip.
          const claimed = await ctx.db
            .updateTable("article_requests")
            .set({ status: "generating", started_at: new Date() })
            .where("id", "=", request.id)
            .where("status", "=", "requested")
            .returning("id")
            .executeTakeFirst();
          if (!claimed) continue;

          try {
            const prompt = styleContext + composeArticlePrompt({ topic: request.topic, brandName, siteDomain });
            // Long-form prose: the full lint applies, including sentence-length variety.
            let draft = await llm.draftWithLintGate(prompt, undefined, { profile: "prose" });
            if (!draft.content.trim()) throw new Error("The model returned no text.");

            // The structure rules are enforced in code, not just asked for. One repair pass with the exact
            // violations; anything still wrong is shown to the reviewer as notes (it does not block the draft:
            // a 118-word section is a reviewer's call, not a reason to throw an article away).
            let structure = lintContentStructure(draft.content);
            if (!structure.passed) {
              const repaired = await llm.draftWithLintGate(repairPrompt(prompt, draft.content, structure.violations), undefined, { profile: "prose" });
              if (repaired.content.trim()) {
                const again = lintContentStructure(repaired.content);
                if (again.violations.length <= structure.violations.length) { draft = repaired; structure = again; }
              }
            }
            const notes = structure.violations.length
              ? `\n\nStructure notes for the reviewer (the draft does not fully meet the house structure):\n${structure.violations.map((v) => `- ${v}`).join("\n")}`
              : "";

            const artifact = await ctx.db
              .insertInto("artifacts")
              .values({
                tenant_id: ctx.tenantId,
                run_id: _input.runId,
                kind: "blog_post_draft",
                period_start: today,
                period_end: today,
                storage_ref: "inline",
                content: draft.content,
                // A draft that failed the gate after its retries is surfaced as lint_failed, never silently shipped.
                status: draft.lintPassed ? "pending_review" : "lint_failed",
                attempt_count: draft.attempts,
                lint_output: draft.lintOutput + notes,
              })
              .returning("id")
              .executeTakeFirstOrThrow();

            await ctx.db
              .updateTable("article_requests")
              .set({ status: "done", finished_at: new Date(), artifact_id: artifact.id, error: null })
              .where("id", "=", request.id)
              .execute();
            done++;
          } catch (err) {
            // The failure belongs to this request and is shown to the person who asked. It does not count
            // against their monthly cap, and it does not stop the other requests in the queue.
            const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
            await ctx.db
              .updateTable("article_requests")
              .set({ status: "failed", finished_at: new Date(), error: message })
              .where("id", "=", request.id)
              .execute();
            ctx.logger.warn("article-writer: request failed", { requestId: request.id, error: message });
            failed++;
          }
        }

        ctx.logger.info("article-writer: run complete", { processed: queued.length, done, failed });
        return { processed: queued.length, done, failed };
      },
    },
  ],
};
