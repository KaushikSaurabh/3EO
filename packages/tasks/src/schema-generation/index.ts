import type { StepContext, TaskModule } from "../types.js";
import { validateHtmlStructuredData } from "../schema-validation/validator.js";
import { buildStyleContext } from "../content-style-context.js";

export interface SchemaGenerationInput {
  baseUrl: string;
  runId: string;
}

interface GatheredPage {
  url: string;
  html: string;
  findings: any[];
}

export const schemaGenerationTask: TaskModule = {
  taskId: "schema-generation",
  steps: [
    {
      name: "gather",
      run: async (ctx: StepContext, input: SchemaGenerationInput) => {
        const unresolvedFindings = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "schema-validation")
          .where("resolved_at", "is", null)
          .select(["id", "entity_url", "finding_type", "severity", "detail"])
          .execute();

        if (unresolvedFindings.length === 0) {
          ctx.logger.info("schema-generation: no unresolved schema-validation findings found");
          return { pages: [], runId: input.runId };
        }

        const byUrl: Record<string, any[]> = {};
        for (const f of unresolvedFindings) {
          if (!f.entity_url) continue;
          if (!byUrl[f.entity_url]) byUrl[f.entity_url] = [];
          byUrl[f.entity_url].push({
            type: f.finding_type,
            severity: f.severity,
            detail: typeof f.detail === 'string' ? JSON.parse(f.detail) : f.detail,
          });
        }

        const pages: GatheredPage[] = [];
        const fetcher = ctx.clients.htmlFetcher;

        for (const [url, findings] of Object.entries(byUrl)) {
          let html = "";
          if (fetcher) {
            try {
              html = await fetcher.fetchHtml(url);
            } catch (err) {
              ctx.logger.error("schema-generation: failed to fetch HTML for page", { url, error: String(err) });
              continue; // Skip page if we can't get content to ground it
            }
          } else {
             ctx.logger.warn("schema-generation: htmlFetcher not found in clients");
          }
          if (html) {
             pages.push({ url, html, findings });
          }
        }

        ctx.logger.info("schema-generation: gathered pages for generation", { count: pages.length });
        return { pages, runId: input.runId };
      },
    },
    {
      name: "generate",
      run: async (ctx: StepContext, input: { pages: GatheredPage[]; runId: string }) => {
        if (!input.pages || input.pages.length === 0) {
          return { written: 0 };
        }

        if (!ctx.clients.llm) {
          throw new Error("schema-generation: llm client is not configured on ctx.clients.llm");
        }

        let written = 0;
        const today = new Date().toISOString().split("T")[0];

        for (const page of input.pages) {
          // Truncated to keep the prompt bounded - the comment used to sit
          // inside the template literal itself and leaked into the actual
          // LLM prompt as trailing junk text after the HTML.
          const truncatedHtml = page.html.substring(0, 5000);
          const prompt = `Generate a JSON-LD structured data script block to fix the following schema issues for the page ${page.url}.

Issues to fix:
${JSON.stringify(page.findings, null, 2)}

Use the following HTML content of the page to ground the generated schema (e.g., use real headings, questions/answers if fixing FAQPage, etc.):
--- HTML CONTENT ---
${truncatedHtml}
--- END HTML CONTENT ---

Return ONLY a valid JSON-LD <script type="application/ld+json"> block or a bare JSON object representing the structured data. Do not include markdown formatting or explanations.`;

          const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "schema_json");
          const finalPrompt = styleContext ? styleContext + prompt : prompt;
          const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, { profile: "structured" });
          let generatedContent = draftResult.content.trim();

          // Strip markdown code blocks if the LLM still returns them despite instructions
          if (generatedContent.startsWith("\`\`\`json")) {
             generatedContent = generatedContent.replace(/^\`\`\`json\s*/, '').replace(/\s*\`\`\`$/, '');
          } else if (generatedContent.startsWith("\`\`\`html")) {
             generatedContent = generatedContent.replace(/^\`\`\`html\s*/, '').replace(/\s*\`\`\`$/, '');
          }

          let selfCheckPassed = true;
          let selfCheckOutput = draftResult.lintOutput || "";

          let htmlToValidate = generatedContent;
          if (!generatedContent.includes("<script")) {
            htmlToValidate = `<script type="application/ld+json">\n${generatedContent}\n</script>`;
          }

          const issues = validateHtmlStructuredData(htmlToValidate);
          const errorIssues = issues.filter(i => i.severity === 'error');

          if (errorIssues.length > 0) {
            selfCheckPassed = false;
            const issueMsgs = errorIssues.map(i => i.detail.message).join("; ");
            selfCheckOutput = selfCheckOutput ? `${selfCheckOutput}\nSelf-check errors: ${issueMsgs}` : `Self-check errors: ${issueMsgs}`;
          }

          const status = draftResult.lintPassed && selfCheckPassed ? "pending_review" : "lint_failed";

          await ctx.db
            .insertInto("artifacts")
            .values({
              tenant_id: ctx.tenantId,
              run_id: input.runId,
              kind: "schema_json",
              period_start: today,
              period_end: today,
              storage_ref: "inline",
              content: generatedContent,
              status: status,
              attempt_count: 1,
              lint_output: selfCheckOutput || null,
            })
            .execute();
          
          written++;
        }

        ctx.logger.info("schema-generation: completed generation", { written });
        return { written };
      }
    }
  ]
};
