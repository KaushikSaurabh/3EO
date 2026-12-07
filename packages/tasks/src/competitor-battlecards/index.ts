import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";
import { flagUnsourcedSpecifics } from "./../article-writer/flag-specifics.js";
import { sql } from "kysely";

export interface CompetitorBattlecardsInput {
  runId: string;
  brandNames: string[];
  competitorDomains: string[];
  competitorNames: string[];
  siteDomain: string;
}

interface CompetitorData {
  domain: string;
  name: string;
  shareOfVoice?: number;
}

export const competitorBattlecardsTask: TaskModule = {
  taskId: "competitor-battlecards",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: CompetitorBattlecardsInput) => {
        if (!input.competitorDomains || input.competitorDomains.length === 0) {
          ctx.logger.info("competitor-battlecards: no competitor domains configured, skipping");
          return { runId: input.runId, brandNames: input.brandNames, competitors: [] };
        }

        const competitors: CompetitorData[] = [];
        for (let i = 0; i < input.competitorDomains.length; i++) {
          const domain = input.competitorDomains[i]!;
          const name = input.competitorNames?.[i] || domain;
          competitors.push({ domain, name });
        }

        // Try to fetch AI citation share of voice if available
        // It's usually stored in metrics table under ai_citation_share_of_voice
        // We'll look for recent metrics for the competitors
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        for (const comp of competitors) {
           const row = await ctx.db
            .selectFrom("metrics")
            .select(["value"])
            .where("tenant_id", "=", ctx.tenantId)
            .where("metric_key", "=", "ai_citation_share_of_voice")
            .where(sql`dimensions->>'domain'`, "=", comp.domain)
            .where("period_date", ">=", thirtyDaysAgo!)
            .orderBy("period_date", "desc")
            .limit(1)
            .executeTakeFirst();

           if (row && typeof row.value === 'number') {
             comp.shareOfVoice = row.value;
           }
        }

        const brandData: CompetitorData = {
           domain: "brand", // Placeholder
           name: input.brandNames[0] || "Your Brand",
        };

        // Brand share of voice
        const brandRow = await ctx.db
          .selectFrom("metrics")
          .select(["value"])
          .where("tenant_id", "=", ctx.tenantId)
          .where("metric_key", "=", "ai_citation_share_of_voice")
          .where(sql`dimensions->>'domain'`, "=", input.siteDomain)
          .where("period_date", ">=", thirtyDaysAgo!)
          .orderBy("period_date", "desc")
          .limit(1)
          .executeTakeFirst();

        if (brandRow && typeof brandRow.value === 'number') {
           brandData.shareOfVoice = brandRow.value;
        }

        ctx.logger.info("competitor-battlecards: gathered competitors", { count: competitors.length });

        return { runId: input.runId, brandNames: input.brandNames, brandData, competitors };
      }
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { runId: string, brandNames: string[], brandData: CompetitorData, competitors: CompetitorData[] }) => {
        if (!input.competitors || input.competitors.length === 0) {
           return { written: 0 };
        }

        if (!ctx.clients.llm) {
          throw new Error("competitor-battlecards: llm client is not configured on ctx.clients.llm");
        }

        const brandName = input.brandNames[0] || "the brand";

        let promptBody = `Draft a side-by-side Competitor Battlecard comparing ${brandName} against its key competitors.\n\n`;

        promptBody += `Brand: ${brandName}\n`;
        if (input.brandData?.shareOfVoice !== undefined) {
           promptBody += `Brand AI Share of Voice: ${input.brandData.shareOfVoice}%\n`;
        }

        promptBody += `\nCompetitors:\n`;
        for (const comp of input.competitors) {
           promptBody += `- ${comp.name} (${comp.domain})\n`;
           if (comp.shareOfVoice !== undefined) {
              promptBody += `  AI Share of Voice: ${comp.shareOfVoice}%\n`;
           }
        }

        promptBody += `\nFor each competitor, provide a structured comparison:\n`;
        promptBody += `- Core strengths of ${brandName} against this competitor.\n`;
        promptBody += `- Key weaknesses or gaps where the competitor outperforms.\n`;
        promptBody += `- Strategic recommendations for positioning ${brandName} against them in AI overviews and general SEO.\n\n`;
        // Same lesson as the article writer: a model with no web access invents specifics when asked for substance,
        // and this one makes claims about third-party companies.
        promptBody += `You have no web access and know these companies only from general public knowledge. Write only qualitative points you are confident are widely known.
`;
        promptBody += `State no figures, dates, prices, customer counts, rankings, funding or named product features unless they are given above. Never put a source in brackets or parentheses.
`;
        promptBody += `Mark any claim about a competitor that you are not certain is true with [CHECK] straight after it. Where a metric or fact would help but you do not have it, write [SOURCE NEEDED: what to look up]. A human verifies every marker before this is approved.`;

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "competitor_battlecard");
        const finalPrompt = styleContext ? styleContext + "\n" + promptBody : promptBody;

        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });

        // The model cannot be trusted to flag its own inventions: mark every unmarked sentence with a figure or citation.
        const flagged = flagUnsourcedSpecifics(draftResult.content);
        const flagNote = flagged.flagged > 0
          ? `

Automatic fact check: ${flagged.flagged} sentence${flagged.flagged === 1 ? "" : "s"} with a figure, date or citation ${flagged.flagged === 1 ? "was" : "were"} marked [CHECK] because the writer cannot look facts up.`
          : "";

        const today = new Date().toISOString().split("T")[0]!;
        const status = draftResult.lintPassed ? "pending_review" : "lint_failed";

        await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: input.runId,
            kind: "competitor_battlecard",
            period_start: today,
            period_end: today,
            storage_ref: "inline",
            content: flagged.text,
            status: status,
            attempt_count: draftResult.attempts,
            lint_output: draftResult.lintOutput ? draftResult.lintOutput + flagNote : flagNote || null,
          })
          .execute();

        ctx.logger.info("competitor-battlecards: completed drafting", { status });

        return { written: 1 };
      }
    }
  ]
};
