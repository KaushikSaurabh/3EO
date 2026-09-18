import type { StepContext, TaskModule } from "../types.js";
import { buildStyleContext } from "../content-style-context.js";

export interface BlogPostDraftInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export function composePromptBrief(
  findings: Array<{ finding_type: string; severity: string; detail: any }>,
  metrics: Array<{ metric_key: string; value: string | number; period_date: string }>,
  topQueries: Array<{ query: string; clicks: number }>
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

  if (topQueries.length > 0) {
    brief += "Real GSC Top Queries (For FAQ sourcing):\n";
    for (const q of topQueries) {
      brief += `- "${q.query}" (${q.clicks} clicks)\n`;
    }
    brief += "\n";
  }

  brief += `Please draft a technical SEO and performance blog post addressing the above observations.
You MUST output a JSON object exactly matching this Keystatic schema:
{
  "title": "A real, generated title",
  "dek": "A real standfirst/dek generated from the content",
  "takeaways": ["String array of takeaways"],
  "figures": [{"n": "number", "unit": "unit", "label": "label"}],
  "figuresSource": [{"label": "label", "href": "url"}],
  "faq": [{"q": "Question (must be from the provided Real GSC Top Queries)?", "a": "Answer (30-50 words)"}],
  "sources": [{"label": "label", "href": "url"}],
  "category": "reasonable category",
  "tags": ["tag1", "tag2"],
  "body": "The actual article content formatted as MDX following the structure rules."
}

CRITICAL INSTRUCTIONS FOR JSON PROPERTIES:
- \`takeaways\`, \`figures\`, \`figuresSource\`, \`sources\` must be grounded strictly in the provided findings/metrics. Do not invent numbers or guess URLs.
- \`faq\` MUST only use questions from the "Real GSC Top Queries" section provided above. If no top queries are provided, \`faq\` must be an empty array [].
- \`hero\` and \`author\` must be completely omitted (OUT OF SCOPE, do not populate even with placeholders).

CRITICAL INSTRUCTIONS FOR \`body\` FIELD (MDX):
- Must have exactly ONE true H1 (e.g. \`# Title\`).
- Every subheading (H2) must be in QUESTION format (end in '?'), except for Conclusion and FAQ.
- Each section (split by H2) must have >= 2 paragraphs and >= 120 words.
- The conclusion must be a single H2 called \`## Conclusion\`, exactly one paragraph, and <= 100 words.
- If you have FAQs, they must be in an H2 exactly titled \`## Frequently Asked Questions\`, and each question must be an H3 starting with \`### Q: \`. Answers must be 30-50 words.
- The article should ideally be 1800+ words if the topic supports it, but do not pad with filler.
- DO NOT USE EM-DASHES (—). Use en-dashes (–) only for ranges.

Output valid JSON only. No surrounding markdown formatting (do not wrap in \`\`\`json).
`;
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

        const prop = await ctx.db
          .selectFrom("tenant_properties")
          .where("tenant_id", "=", ctx.tenantId)
          .where("provider", "=", "gsc")
          .where("property_type", "=", "site_url")
          .select("property_id")
          .executeTakeFirst();

        let topQueries: Array<{ query: string; clicks: number }> = [];

        if (prop && ctx.clients.gsc?.fetchTopQueries) {
          try {
             const queries = await ctx.clients.gsc.fetchTopQueries(prop.property_id, {
               startDate: periodStart,
               endDate: periodEnd,
             }, 10);
             topQueries = queries.map(q => ({ query: q.query, clicks: q.clicks }));
          } catch (e) {
             ctx.logger.warn("blog-post-draft: failed to fetch top queries for FAQ", { error: e });
          }
        }

        const brief = composePromptBrief(findings, metrics, topQueries);
        ctx.logger.info("blog-post-draft: gathered context", { findingsCount: findings.length, metricsCount: metrics.length, queriesCount: topQueries.length });

        return { prompt: brief, topQueries, ...input };
      },
    },
    {
      name: "draft",
      run: async (ctx: StepContext, input: { prompt: string; topQueries: Array<{ query: string; clicks: number }>; runId: string; periodStart: string; periodEnd: string }) => {
        if (!ctx.clients.llm) {
          throw new Error("blog-post-draft: llm client is not configured on ctx.clients.llm");
        }

        const styleContext = await buildStyleContext(ctx.db, ctx.tenantId, "blog_post_draft");
        const finalPrompt = styleContext ? styleContext + input.prompt : input.prompt;
        const draftResult = await ctx.clients.llm.draftWithLintGate(finalPrompt, undefined, {
          checkArticleStructure: true,
          allowedFaqQuestions: input.topQueries.map((q) => q.query),
        });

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
