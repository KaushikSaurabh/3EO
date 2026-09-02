import type { StepContext, TaskModule } from "../types.js";
import { validateHtmlStructuredData, type SchemaIssue } from "./validator.js";
import { SafeHtmlFetcher } from "./fetcher.js";

export interface SchemaValidationStepInput {
  urls: string[];
  runId: string;
}

export interface PageValidationResult {
  url: string;
  issues: SchemaIssue[];
}

export function toFindingsRows(
  pageResults: PageValidationResult[],
  ctx: { tenantId: string; taskId: string; runId: string }
) {
  return pageResults.flatMap((page) =>
    page.issues.map((issue) => ({
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      finding_type: issue.findingType,
      severity: issue.severity,
      entity_url: page.url,
      detail: JSON.stringify(issue.detail),
      first_seen_at: new Date(),
      last_seen_at: new Date(),
    }))
  );
}

export const schemaValidationTask: TaskModule = {
  taskId: "schema-validation",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: SchemaValidationStepInput) => {
        if (!input.urls || input.urls.length === 0) {
          ctx.logger.warn("schema-validation: no urls provided in input");
          return { pageResults: [], runId: input.runId };
        }

        const fetcher = ctx.clients.htmlFetcher ?? new SafeHtmlFetcher();
        const pageResults: PageValidationResult[] = [];

        for (const url of input.urls) {
          try {
            const html = await fetcher.fetchHtml(url);
            const issues = validateHtmlStructuredData(html);
            pageResults.push({ url, issues });
            ctx.logger.info("schema-validation: audited page structured data", {
              url,
              issueCount: issues.length,
            });
          } catch (err) {
            ctx.logger.error("schema-validation: failed to fetch page for validation", {
              url,
              error: err instanceof Error ? err.message : String(err),
            });
            pageResults.push({
              url,
              issues: [
                {
                  findingType: "schema_malformed_json",
                  severity: "error",
                  detail: {
                    message: `Failed to fetch page HTML: ${err instanceof Error ? err.message : String(err)}`,
                  },
                },
              ],
            });
          }
        }

        return { pageResults, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (
        ctx: StepContext,
        input: { pageResults: PageValidationResult[]; runId: string }
      ) => {
        const findingsRows = toFindingsRows(input.pageResults, {
          tenantId: ctx.tenantId,
          taskId: "schema-validation",
          runId: input.runId,
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("schema-validation: no findings to write (all schemas valid)");
          return { written: 0 };
        }

        await ctx.db
          .insertInto("findings")
          .values(findingsRows)
          .execute();

        ctx.logger.info("schema-validation: written findings to db", {
          count: findingsRows.length,
        });

        return { written: findingsRows.length };
      },
    },
  ],
};
