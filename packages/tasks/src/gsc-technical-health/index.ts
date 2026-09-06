import type { StepContext, TaskModule, GscUrlInspectionResult } from "../types.js";

export interface GscTechnicalHealthStepInput {
  siteUrl: string;
  runId: string;
  urlsToInspect: string[];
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
 * Pure function that turns raw GSC URL inspection results into candidate `findings` rows.
 * Healthy URLs (PASS verdict) yield no findings.
 *
 * `coverageState` is free text mirroring Search Console's own Index Coverage
 * report labels ("Submitted and indexed", "Excluded by 'noindex' tag", ...) -
 * Google publishes no closed enum for it, and real values don't match the
 * ALL_CAPS enum-style strings this code originally assumed ("URL_IS_ON_GOOGLE"
 * etc.) - that exact-match/case-sensitive comparison was true for nearly
 * every real inspection result, firing a spurious finding on almost every
 * URL regardless of actual health. `verdict` (PASS/PARTIAL/FAIL/NEUTRAL) IS a
 * real, documented enum - it's the reliable signal for whether a page is
 * actually fine. coverageState is used below only for detail/best-effort
 * sub-classification, never as the healthy/unhealthy trigger itself.
 */
export function toFindingsRows(
  results: GscUrlInspectionResult[],
  ctx: { tenantId: string; taskId: string; runId: string }
): FindingRow[] {
  const findings: FindingRow[] = [];

  for (const res of results) {
    const isHealthy =
      res.verdict === "PASS" &&
      (!res.userCanonical || !res.googleCanonical || res.userCanonical === res.googleCanonical) &&
      res.mobileUsabilityVerdict !== "FAIL";

    if (isHealthy) {
      continue;
    }

    // 1. Coverage / Index Status Issue - triggered by verdict, not by
    // coverageState (see function comment for why).
    if (res.verdict !== "PASS") {
      let findingType = "coverage_issue";
      let severity = res.verdict === "FAIL" ? "error" : "warning";

      // Best-effort sub-classification from real (case-varying, non-exhaustive
      // - Google documents no closed list) Index Coverage phrases.
      const cs = (res.coverageState ?? "").toLowerCase();
      if (cs.includes("not found") || cs.includes("404") || cs.includes("server error") || cs.includes("5xx") || cs.includes("blocked")) {
        findingType = "crawl_error";
        severity = "error";
      } else if (cs.includes("noindex") || cs.includes("not indexed") || cs.includes("duplicate") || cs.includes("excluded") || cs.includes("canonical")) {
        findingType = "indexing_issue";
      }

      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: findingType,
        severity,
        entity_url: res.inspectionUrl,
        detail: {
          coverageState: res.coverageState,
          verdict: res.verdict,
          indexingState: res.indexingState,
          robotsTxtState: res.robotsTxtState,
          pageFetchState: res.pageFetchState,
          googleCanonical: res.googleCanonical,
          userCanonical: res.userCanonical,
        },
      });
    }

    // 2. Canonical Mismatch Issue
    if (res.userCanonical && res.googleCanonical && res.userCanonical !== res.googleCanonical) {
      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: "indexing_issue",
        severity: "warning",
        entity_url: res.inspectionUrl,
        detail: {
          issue: "canonical_mismatch",
          userCanonical: res.userCanonical,
          googleCanonical: res.googleCanonical,
        },
      });
    }

    // 3. Mobile Usability Issue
    if (res.mobileUsabilityVerdict === "FAIL" || (res.mobileUsabilityIssues && res.mobileUsabilityIssues.length > 0)) {
      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: "coverage_issue",
        severity: res.mobileUsabilityVerdict === "FAIL" ? "error" : "warning",
        entity_url: res.inspectionUrl,
        detail: {
          mobileUsabilityVerdict: res.mobileUsabilityVerdict,
          issues: res.mobileUsabilityIssues,
        },
      });
    }
  }

  return findings;
}

export const gscTechnicalHealthTask: TaskModule = {
  taskId: "gsc-technical-health",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: GscTechnicalHealthStepInput) => {
        if (!ctx.clients.gsc) {
          throw new Error("gsc-technical-health: gsc client is not configured on ctx.clients.gsc");
        }

        const results: GscUrlInspectionResult[] = [];
        for (const url of input.urlsToInspect) {
          const res = await ctx.clients.gsc.inspectUrl(input.siteUrl, url);
          results.push(res);
        }

        ctx.logger.info("gsc-technical-health: inspected URLs", {
          siteUrl: input.siteUrl,
          count: results.length,
        });

        return { results, runId: input.runId };
      },
    },
    {
      name: "write",
      run: async (ctx: StepContext, input: { results: GscUrlInspectionResult[]; runId: string }) => {
        const findingsRows = toFindingsRows(input.results, {
          tenantId: ctx.tenantId,
          taskId: "gsc-technical-health",
          runId: input.runId,
        });

        if (findingsRows.length === 0) {
          ctx.logger.info("gsc-technical-health: no findings to write");
          return { processed: 0, updated: 0, inserted: 0 };
        }

        let updatedCount = 0;
        let insertedCount = 0;

        // Note: SELECT-then-upsert. A partial unique index
        // `(tenant_id, task_id, finding_type, entity_url) WHERE resolved_at IS NULL`
        // can make this atomic once concurrent runners exist in Phase 5.
        //
        // ctx.db is ALREADY the tenant-scoped transaction the runner opened
        // for this step (see runner.ts's step.run(stepCtx, ...) call) - NOT
        // a plain Kysely instance. Calling withTenant(ctx.db, ...) here used
        // to try to open a SECOND transaction on top of that one, which
        // Kysely correctly rejects ("calling the transaction method for a
        // Transaction is not supported") - invisible in unit tests because
        // they mock withTenant as a no-op passthrough, only surfaced against
        // real Postgres. Use ctx.db directly; it's already correctly scoped.
        for (const finding of findingsRows) {
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "gsc-technical-health")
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

        ctx.logger.info("gsc-technical-health: findings written", {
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
