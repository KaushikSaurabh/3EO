import { sql } from "kysely";
import type { StepContext } from "./types.js";

export interface SerpFailure {
  keyword: string;
  reason: string;
}

export interface NotRanked {
  keyword: string;
  domain?: string;
}

/**
 * Findings for the two SERP tasks (rank-tracking, competitor-serp-benchmark).
 *
 * - `keyword_not_ranked`: upserted per keyword (+ domain), not appended every run;
 *   resolved when the keyword ranks again. A keyword that FAILED this run is left
 *   alone (we learned nothing about it), never resolved by accident.
 * - `serp_check_failed`: written when keywords were attempted but NONE could be
 *   checked. Without it a run that did nothing looked identical to a clean run
 *   ("succeeded, 0 metrics"), see AGENTS.md on caught errors. Resolved on the
 *   next run that checks at least one keyword.
 */
export async function syncSerpFindings(
  ctx: StepContext,
  taskId: string,
  runId: string,
  notRanked: NotRanked[],
  failures: SerpFailure[],
  processed: number
): Promise<void> {
  const touched: string[] = [];

  for (const item of notRanked) {
    const detail = JSON.stringify(item.domain ? { keyword: item.keyword, domain: item.domain } : { keyword: item.keyword });
    const existing = await ctx.db
      .selectFrom("findings")
      .select("id")
      .where("tenant_id", "=", ctx.tenantId)
      .where("task_id", "=", taskId)
      .where("finding_type", "=", "keyword_not_ranked")
      .where("resolved_at", "is", null)
      .where(sql`detail->>'keyword'`, "=", item.keyword)
      .where(sql`coalesce(detail->>'domain', '')`, "=", item.domain ?? "")
      .executeTakeFirst();
    touched.push(await upsert(ctx, existing?.id, taskId, runId, "keyword_not_ranked", "info", detail));
  }

  const failedKeywords = failures.map((f) => f.keyword);
  const allFailed = processed === 0 && failures.length > 0;

  if (allFailed) {
    const existing = await ctx.db
      .selectFrom("findings")
      .select("id")
      .where("tenant_id", "=", ctx.tenantId)
      .where("task_id", "=", taskId)
      .where("finding_type", "=", "serp_check_failed")
      .where("resolved_at", "is", null)
      .executeTakeFirst();
    const detail = JSON.stringify({
      message: `No keyword could be checked this run (${failures.length} attempted, 0 succeeded). Check DataForSEO availability, credentials and sandbox mode.`,
      keywordsAttempted: failures.length,
      failures: failures.slice(0, 20),
    });
    touched.push(await upsert(ctx, existing?.id, taskId, runId, "serp_check_failed", "warning", detail));
  } else {
    await ctx.db
      .updateTable("findings")
      .set({ resolved_at: new Date() })
      .where("tenant_id", "=", ctx.tenantId)
      .where("task_id", "=", taskId)
      .where("finding_type", "=", "serp_check_failed")
      .where("resolved_at", "is", null)
      .execute();
  }

  let resolve = ctx.db
    .updateTable("findings")
    .set({ resolved_at: new Date() })
    .where("tenant_id", "=", ctx.tenantId)
    .where("task_id", "=", taskId)
    .where("finding_type", "=", "keyword_not_ranked")
    .where("resolved_at", "is", null);
  if (touched.length > 0) resolve = resolve.where("id", "not in", touched);
  if (failedKeywords.length > 0) resolve = resolve.where(sql`detail->>'keyword'`, "not in", failedKeywords);
  await resolve.execute();
}

async function upsert(
  ctx: StepContext,
  existingId: string | undefined,
  taskId: string,
  runId: string,
  findingType: string,
  severity: string,
  detail: string
): Promise<string> {
  if (existingId) {
    await ctx.db
      .updateTable("findings")
      .set({ last_seen_at: new Date(), detail, run_id: runId, severity })
      .where("id", "=", existingId)
      .execute();
    return existingId;
  }
  const now = new Date();
  const row = await ctx.db
    .insertInto("findings")
    .values({
      tenant_id: ctx.tenantId,
      task_id: taskId,
      run_id: runId,
      finding_type: findingType,
      severity,
      detail,
      first_seen_at: now,
      last_seen_at: now,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}
