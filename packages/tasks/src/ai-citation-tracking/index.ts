import type { AiCaptureClient, AiCaptureResult, StepContext, TaskModule } from "../types.js";
import { sql } from "kysely";
import { toFindingsRows, toVisibilityMetrics, findContentGaps, analyzeWebQueries, selectRepresentativePrompts, findDiscoveredCompetitors, type FullPromptRun } from "./helpers.js";
import { analyzeQueryFanOut } from "./query-fan-out.js";
import { generatePersonaVariants } from "./persona-fanout.js";

export interface AiCitationTrackingStepInput {
  platforms: string[];
  prompts: string[];
  siteDomain: string;
  competitorDomains: string[];
  competitorNames: string[];
  brandNames: string[];
  runId: string;
}

export const aiCitationTrackingTask: TaskModule = {
  taskId: "ai-citation-tracking",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: AiCitationTrackingStepInput) => {
        // aiCapture (DataForSEO API and/or browser) is preferred; a bare browser client still works.
        const cdp = ctx.clients.cdpCapture;
        const capture: AiCaptureClient | undefined = ctx.clients.aiCapture
          ?? (cdp ? { supports: () => true, run: (platform, prompt, options) => cdp.run(platform, prompt, options) as Promise<AiCaptureResult> } : undefined);
        if (!capture) {
          throw new Error("ai-citation-tracking: no capture path is configured. Set DataForSEO credentials (ChatGPT, Claude, Perplexity) and/or CDP_CAPTURE_URL (browser capture).");
        }

        // A platform nothing can serve is skipped and reported in this step's result, never silently
        // dropped and never turned into one error per prompt.
        const platforms = input.platforms.filter((p) => capture.supports(p));
        const skippedPlatforms = input.platforms.filter((p) => !capture.supports(p));
        if (platforms.length === 0) {
          throw new Error(`ai-citation-tracking: none of the tracked platforms (${input.platforms.join(", ")}) can be captured with the configured sources.`);
        }
        if (skippedPlatforms.length > 0) {
          ctx.logger.warn("ai-citation-tracking: skipping platforms with no capture path", { skippedPlatforms });
        }

        const captures = [];
        let costUsd = 0;

        for (const platform of platforms) {
          for (const prompt of input.prompts) {
            try {
              const result = await capture.run(platform, prompt, { webSearch: true });
              costUsd += result.costUsd ?? 0;
              captures.push({ platform, prompt, result });
            } catch (err) {
              captures.push({ platform, prompt, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }

        if (costUsd > 0) await ctx.usage.record("dataforseo", costUsd);

        ctx.logger.info("ai-citation-tracking: fetch complete", {
          platforms: platforms.length,
          skippedPlatforms: skippedPlatforms.length,
          prompts: input.prompts.length,
          captures: captures.length,
          costUsd,
        });

        return {
          captures,
          skippedPlatforms,
          costUsd,
          siteDomain: input.siteDomain,
          competitorDomains: input.competitorDomains,
          competitorNames: input.competitorNames,
          brandNames: input.brandNames,
          runId: input.runId
        };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { captures: any[]; siteDomain: string; competitorDomains: string[]; competitorNames: string[]; brandNames: string[]; runId: string }) => {
        const findingsRows = await toFindingsRows(input.captures, {
          tenantId: ctx.tenantId,
          taskId: "ai-citation-tracking",
          runId: input.runId,
          db: ctx.db
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("ai-citation-tracking: no findings to write");
          return { processed: 0, updated: 0, inserted: 0 };
        }

        let updatedCount = 0;
        let insertedCount = 0;

        for (const finding of findingsRows) {
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-citation-tracking")
            .where("finding_type", "=", finding.finding_type)
            .where("entity_url", "=", finding.entity_url)
            .where("resolved_at", "is", null)
            // Incorporate Kysely detail check to separate different platforms/prompts on the same page
            .where(
              sql`detail->>'platform'`, "=", finding.detail.platform
            )
            .where(
              sql`detail->>'prompt'`, "=", finding.detail.prompt
            )
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: new Date(),
                detail: JSON.stringify(finding.detail),
                run_id: finding.run_id,
                severity: finding.severity,
              })
              .where("id", "=", existing.id)
              .execute();
            updatedCount++;
          } else {
            await ctx.db
              .insertInto("findings")
              .values({
                tenant_id: finding.tenant_id,
                task_id: finding.task_id,
                run_id: finding.run_id,
                finding_type: finding.finding_type,
                severity: finding.severity,
                entity_url: finding.entity_url,
                detail: JSON.stringify(finding.detail),
                first_seen_at: new Date(),
                last_seen_at: new Date(),
              })
              .execute();
            insertedCount++;
          }
        }

        ctx.logger.info("ai-citation-tracking: findings written", {
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        });

        return {
          ...input,
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        };
      },
    },
    {
      name: "rollup",
      run: async (ctx: StepContext, input: { captures: any[]; siteDomain: string; competitorDomains: string[]; competitorNames: string[]; brandNames: string[]; runId: string }) => {
        const tenant = await ctx.db.selectFrom("tenants").select("default_location_code").where("id", "=", ctx.tenantId).executeTakeFirst();
        const locationCode = tenant?.default_location_code;

        const periodDate = new Date().toISOString().slice(0, 10);
        const metricsRows = toVisibilityMetrics(
          input.captures,
          input.siteDomain,
          input.competitorDomains,
          input.competitorNames,
          input.brandNames,
          {
            tenantId: ctx.tenantId,
            taskId: "ai-citation-tracking",
            runId: input.runId,
            periodDate,
            locationCode,
          }
        );

        if (metricsRows.length === 0) {
          ctx.logger.info("ai-citation-tracking: no metrics to write");
          return { written: 0 };
        }

        await ctx.db
          .insertInto("metrics")
          .values(
            metricsRows.map((r) => ({
              ...r,
              value: String(r.value),
              dimensions: JSON.stringify(r.dimensions),
            }))
          )
          .onConflict((oc) =>
            oc
              .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
              .doUpdateSet((eb) => ({
                value: eb.ref("excluded.value"),
                observed_at: new Date(),
              }))
          )
          .execute();

        const fullRuns: FullPromptRun[] = input.captures
          .filter(c => c.result)
          .map(c => {
            const citations = c.result.citations || [];
            const textContent = c.result.textContent || "";
            const normCompetitors = input.competitorDomains.map(d => d.replace(/^www\./, "").toLowerCase());

            const hasBrandCitation = citations.some((cit: any) => cit.domain.replace(/^www\./, "").toLowerCase() === input.siteDomain.replace(/^www\./, "").toLowerCase());
            const hasBrandTextMention = input.brandNames.some((name) => textContent.toLowerCase().includes(name.toLowerCase()));
            const isBrandMentioned = hasBrandCitation || hasBrandTextMention;

            const competitorsMentioned = new Set<string>();
            for (const cit of citations) {
                const normCit = cit.domain.replace(/^www\./, "").toLowerCase();
                if (normCompetitors.includes(normCit)) competitorsMentioned.add(normCit);
            }
            for (const cName of input.competitorNames) {
                if (textContent.toLowerCase().includes(cName.toLowerCase())) competitorsMentioned.add(cName);
            }

            return {
              promptId: c.prompt, // using prompt as promptId
              promptValue: c.prompt,
              brandMentioned: isBrandMentioned,
              competitorsMentioned: Array.from(competitorsMentioned),
              webQueries: c.result.webQueries || [],
              textContent,
              model: c.platform,
              rawCitations: citations
            };
          });

        const contentGaps = findContentGaps(fullRuns);
        const webQueryInsights = analyzeWebQueries(fullRuns);
        const discoveredCompetitors = findDiscoveredCompetitors(fullRuns, input.siteDomain, input.competitorDomains);

        if (ctx.clients.llm) {
          const styleContext = `Content Standards:\n- No em-dash "—" anywhere. En-dash "–" only in numeric/time ranges.\n- No negative parallelism ("not just X, but Y").\n- Do not use banned vocab: delve, tapestry, testament to, underscore, pivotal, boasts, nestled, vibrant, foster, showcasing, highlighting, leverage, crucial, seamless, robust, game-changer, realm, navigating, landscape, multifaceted, nuanced, intricate, elevate, embark, unlock, harness, bustling, meticulous.`;

          for (const gap of contentGaps) {
            const competitorsList = gap.competitorsMentioned.join(", ");
            const brandList = input.brandNames.join(", ");
            const prompt = `${styleContext}\n\nTask: Write a short, concrete outreach brief (2-3 sentences) explaining what content or angle would plausibly earn a citation for the brand '${brandList}' in response to the user prompt '${gap.promptValue}', given that competitors '${competitorsList}' are currently cited. Be direct and concrete.`;
            try {
              const res = await ctx.clients.llm.draftWithLintGate(prompt, 3);
              if (res.lintPassed) {
                gap.outreachBrief = res.content;
                ctx.usage.record("llm", 0.005); // rough typical cost
              }
            } catch (err) {
              ctx.logger.warn("ai-citation-tracking: llm brief draft failed", { err: String(err), promptId: gap.promptId });
            }
          }
        }

        // Compute prompt SoVs for selectRepresentativePrompts
        const promptSoVs = Array.from(new Set(fullRuns.map(r => r.promptId))).map(promptId => {
           const pruns = fullRuns.filter(r => r.promptId === promptId);
           const bm = pruns.filter(r => r.brandMentioned).length;
           let cm = 0;
           for(const r of pruns) cm += r.competitorsMentioned.length; // rough
           const sov = (bm + cm) === 0 ? null : Math.round((bm / (bm + cm)) * 100);
           return { promptId, sov, totalCompetitorMentions: cm };
        });

        // isBrandedFn simply checks if any brand name is a substring of the prompt
        const isBrandedFn = (promptId: string) => input.brandNames.some(bn => promptId.toLowerCase().includes(bn.toLowerCase()));

        const representativePrompts = selectRepresentativePrompts(promptSoVs, isBrandedFn);

        const extraFindings = [];

        for (const gap of contentGaps) {
           extraFindings.push({
             finding_type: "ai_citation_content_gap",
             severity: "info",
             entity_url: gap.promptValue,
             detail: gap
           });
        }

        for (const wq of webQueryInsights) {
           extraFindings.push({
             finding_type: "ai_citation_web_query_insight",
             severity: "info",
             entity_url: wq.query,
             detail: wq
           });
        }

        for (const rp of representativePrompts) {
           extraFindings.push({
             finding_type: "ai_citation_prompt_highlights",
             severity: "info",
             entity_url: rp.promptId,
             detail: rp
           });
        }

        for (const dc of discoveredCompetitors) {
           extraFindings.push({
             finding_type: "ai_citation_discovered_competitor",
             severity: "info",
             entity_url: dc.domain,
             detail: dc
           });
        }

        // Query fan-out: richer than webQueryInsights above (term cloud,
        // word-change analysis, per-model/per-prompt breakdowns) - ported
        // from elmo's own fanout-analysis.ts, ./query-fan-out.js's own
        // header comment has the full provenance.
        const fanOutAnalysis = analyzeQueryFanOut(fullRuns);
        if (fanOutAnalysis.totalQueries > 0) {
          extraFindings.push({
            finding_type: "ai_citation_query_fan_out",
            severity: "info",
            entity_url: "query-fan-out",
            detail: fanOutAnalysis
          });
        }

        // Persona fan-out: bounded to the same representative prompts already
        // selected above, not every prompt - keeps LLM cost proportional to
        // what selectRepresentativePrompts already decided is worth surfacing.
        if (ctx.clients.llm) {
          for (const rp of representativePrompts) {
            try {
              const variants = await generatePersonaVariants(ctx.clients.llm, rp.promptId);
              if (variants.length > 0) {
                extraFindings.push({
                  finding_type: "ai_citation_persona_variants",
                  severity: "info",
                  entity_url: rp.promptId,
                  detail: { promptId: rp.promptId, variants }
                });
              }
            } catch (err) {
              ctx.logger.warn("ai-citation-tracking: persona fan-out failed", { err: String(err), promptId: rp.promptId });
            }
          }
        }

        if (extraFindings.length > 0) {
           await ctx.db
             .insertInto("findings")
             .values(extraFindings.map(ef => ({
                tenant_id: ctx.tenantId,
                task_id: "ai-citation-tracking",
                run_id: input.runId,
                finding_type: ef.finding_type,
                severity: ef.severity,
                entity_url: ef.entity_url,
                detail: JSON.stringify(ef.detail),
                first_seen_at: new Date(),
                last_seen_at: new Date()
             })))
             .execute();
        }

        ctx.logger.info("ai-citation-tracking: metrics rollup complete", {
          written: metricsRows.length,
          extraFindings: extraFindings.length
        });

        return { written: metricsRows.length, findingsWritten: extraFindings.length };
      }
    }
  ],
};
