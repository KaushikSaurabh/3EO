import type { StepContext, TaskModule, CrawlResult, CrawlingPageResult } from "../types.js";
import { sql } from "kysely";

export interface ImageAltAuditStepInput {
  siteUrl: string;
  runId: string;
}

export interface FindingRow {
  tenant_id: string;
  task_id: string;
  run_id: string;
  finding_type: string;
  severity: string;
  entity_url: string;
  detail: Record<string, unknown>;
}

/**
 * Pure function that turns raw Crawler results into candidate `findings` rows.
 * Only images with status === "missing" yield findings. Empty (decorative) are deliberately skipped.
 */
export function toFindingsRows(
  result: CrawlResult,
  ctx: { tenantId: string; taskId: string; runId: string }
): FindingRow[] {
  const findings: FindingRow[] = [];

  for (const page of result.pages) {
    for (const img of page.images) {
      if (img.status === "missing") {
        findings.push({
          tenant_id: ctx.tenantId,
          task_id: ctx.taskId,
          run_id: ctx.runId,
          finding_type: "missing_alt_text",
          severity: "warning",
          entity_url: page.url,
          detail: {
            src: img.src,
          },
        });
      }
    }
  }

  return findings;
}

export const imageAltAuditTask: TaskModule = {
  taskId: "image-alt-audit",
  steps: [
    {
      name: "crawl",
      run: async (ctx: StepContext, input: ImageAltAuditStepInput) => {
        if (!ctx.clients.crawler) {
          throw new Error("image-alt-audit: crawler client is not configured on ctx.clients.crawler");
        }

        const crawlResult = await ctx.clients.crawler.crawl(input.siteUrl);

        ctx.logger.info("image-alt-audit: crawled site", {
          siteUrl: input.siteUrl,
          totalCrawled: crawlResult.totalCrawled,
        });

        return { crawlResult, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { crawlResult: CrawlResult; runId: string }) => {
        const findingsRows = toFindingsRows(input.crawlResult, {
          tenantId: ctx.tenantId,
          taskId: "image-alt-audit",
          runId: input.runId,
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("image-alt-audit: no findings to write");
          return { processed: 0, updated: 0, inserted: 0 };
        }

        let updatedCount = 0;
        let insertedCount = 0;

        // ctx.db is ALREADY the tenant-scoped transaction the runner opened
        // for this step - not a plain Kysely instance. withTenant(ctx.db, ...)
        // used to try to open a SECOND, nested transaction on top of that,
        // which Kysely rejects. Use ctx.db directly.
        for (const finding of findingsRows) {
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "image-alt-audit")
            .where("finding_type", "=", finding.finding_type)
            .where("entity_url", "=", finding.entity_url)
            .where(sql`detail->>'src'`, "=", String(finding.detail.src))
            .where("resolved_at", "is", null)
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

        ctx.logger.info("image-alt-audit: findings written", {
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        });

        return {
          processed: findingsRows.length,
          updated: updatedCount,
          inserted: insertedCount,
        };
      },
    },
  ],
};
