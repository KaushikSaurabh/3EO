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
          // Resolve any open findings
          const openTypesQuery = await ctx.db
            .selectFrom("findings")
            .select("finding_type")
            .distinct()
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "schema-validation")
            .where("resolved_at", "is", null)
            .execute();

          for (const row of openTypesQuery) {
            await ctx.db
              .updateTable("findings")
              .set({ resolved_at: new Date() })
              .where("tenant_id", "=", ctx.tenantId)
              .where("task_id", "=", "schema-validation")
              .where("finding_type", "=", row.finding_type)
              .where("resolved_at", "is", null)
              .execute();
          }

          ctx.logger.info("schema-validation: no findings to write (all schemas valid)");
          return { written: 0 };
        }

        let touchedIds: string[] = [];
        const seenFindingTypes = new Set<string>();

        for (const finding of findingsRows) {
          seenFindingTypes.add(finding.finding_type);
          const detailStr = finding.detail;

          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "schema-validation")
            .where("finding_type", "=", finding.finding_type)
            .where("entity_url", "=", finding.entity_url)
            .where("resolved_at", "is", null)
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: new Date(),
                detail: detailStr,
                run_id: finding.run_id,
                severity: finding.severity,
              })
              .where("id", "=", existing.id)
              .execute();
            touchedIds.push(existing.id);
          } else {
            const inserted = await ctx.db
              .insertInto("findings")
              .values({
                tenant_id: finding.tenant_id,
                task_id: finding.task_id,
                run_id: finding.run_id,
                finding_type: finding.finding_type,
                severity: finding.severity,
                entity_url: finding.entity_url,
                detail: detailStr,
                first_seen_at: new Date(),
                last_seen_at: new Date(),
              })
              .returning("id")
              .executeTakeFirst();
            if (inserted) {
              touchedIds.push(inserted.id);
            }
          }
        }

        // We need to resolve open findings that we didn't touch.
        // First get distinct finding types for this task that are open.
        const openTypesQuery = await ctx.db
          .selectFrom("findings")
          .select("finding_type")
          .distinct()
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "schema-validation")
          .where("resolved_at", "is", null)
          .execute();

        const openTypes = openTypesQuery.map(row => row.finding_type);
        for (const type of openTypes) {
          let resolveQuery = ctx.db
            .updateTable("findings")
            .set({ resolved_at: new Date() })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "schema-validation")
            .where("finding_type", "=", type)
            .where("resolved_at", "is", null);

          if (touchedIds.length > 0) {
            resolveQuery = resolveQuery.where("id", "not in", touchedIds);
          }
          await resolveQuery.execute();
        }

        ctx.logger.info("schema-validation: written findings to db", {
          count: findingsRows.length,
        });

        return { written: findingsRows.length };
      },
    },
  ],
};
