import type { StepContext, TaskModule, CrawlResult } from "../types.js";

export interface InternalLinkingAuditStepInput {
  siteUrl: string;
  runId: string;
}

interface InternalLinkingAuditFindingRow {
  tenant_id: string;
  task_id: string;
  run_id: string;
  finding_type: string;
  severity: string;
  entity_url: string;
  detail: Record<string, unknown>;
}

export function toInternalLinkingAuditFindingsRows(
  result: CrawlResult,
  ctx: { tenantId: string; taskId: string; runId: string }
): InternalLinkingAuditFindingRow[] {
  const findings: InternalLinkingAuditFindingRow[] = [];
  
  const urlStatusMap = new Map<string, number>();
  for (const page of result.pages) {
    urlStatusMap.set(page.url, page.statusCode);
  }

  for (const page of result.pages) {
    const brokenLinks: Array<{ targetUrl: string; statusCode: number }> = [];
    const unreachableLinks: Array<{ targetUrl: string }> = [];

    for (const link of page.internalLinks) {
      if (urlStatusMap.has(link)) {
        const statusCode = urlStatusMap.get(link)!;
        if (statusCode >= 400 || statusCode === 0) {
          brokenLinks.push({ targetUrl: link, statusCode });
        }
      } else {
        unreachableLinks.push({ targetUrl: link });
      }
    }

    if (brokenLinks.length > 0) {
      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: "broken_internal_link",
        severity: "error",
        entity_url: page.url,
        detail: { links: brokenLinks },
      });
    }

    if (unreachableLinks.length > 0) {
      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: "unreachable_internal_link",
        severity: "warning",
        entity_url: page.url,
        detail: { links: unreachableLinks },
      });
    }
  }

  return findings;
}

export const internalLinkingAuditTask: TaskModule = {
  taskId: "internal-linking-audit",
  steps: [
    {
      name: "crawl",
      run: async (ctx: StepContext, input: InternalLinkingAuditStepInput) => {
        if (!ctx.clients.crawler) {
          throw new Error("internal-linking-audit: crawler client is not configured on ctx.clients.crawler");
        }

        const result = await ctx.clients.crawler.crawl(input.siteUrl);

        ctx.logger.info("internal-linking-audit: crawled site", {
          siteUrl: input.siteUrl,
          totalCrawled: result.totalCrawled,
        });

        return { result, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { result: CrawlResult; runId: string }) => {
        const findingsRows = toInternalLinkingAuditFindingsRows(input.result, {
          tenantId: ctx.tenantId,
          taskId: "internal-linking-audit",
          runId: input.runId,
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("internal-linking-audit: no findings to write");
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
            .where("task_id", "=", "internal-linking-audit")
            .where("finding_type", "=", finding.finding_type)
            .where("entity_url", "=", finding.entity_url)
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

        ctx.logger.info("internal-linking-audit: findings written", {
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
