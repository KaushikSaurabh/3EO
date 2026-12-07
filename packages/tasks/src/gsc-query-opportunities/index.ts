import { sql } from "kysely";
import type { GscQueryRow, StepContext, TaskModule } from "../types.js";
import { usableQuestion } from "../untrusted-text.js";

// What do people search to find this site, and where is there room to win more? This is the "learning" behind the
// article suggestions in Studio: searches where the site already appears but sits just off the first page.
// Free (Search Console), so Tier A.

export const FINDING_TYPE = "search_query_opportunity";
export const TASK_ID = "gsc-query-opportunities";
/** Fewer impressions than this is noise, not demand. */
export const MIN_IMPRESSIONS = 20;
/** Already in the top three: nothing to win. Beyond 30: too far to reach with one article. */
export const MIN_POSITION = 3;
export const MAX_POSITION = 30;
export const MAX_OPPORTUNITIES = 30;

export interface GscQueryOpportunitiesInput {
  siteUrl: string;
  runId: string;
  startDate: string;
  endDate: string;
  /** Words that identify the brand itself; searches containing them are people looking for the brand, not topics. */
  brandTerms: string[];
}

const QUESTION_START = /^(how|what|why|when|where|which|who|whom|whose|is|are|was|were|can|could|should|does|do|did|will|would|has|have)\b/i;

export function looksLikeQuestion(query: string): boolean {
  return QUESTION_START.test(query.trim()) || query.trim().endsWith("?");
}

export interface Opportunity extends GscQueryRow { question: boolean }

/** Pure selection rule, so it can be tested without a database. */
export function selectOpportunities(rows: GscQueryRow[], brandTerms: string[]): Opportunity[] {
  const terms = brandTerms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 4);
  const seen = new Set<string>();
  return rows
    .map((r) => ({ ...r, query: r.query.trim().replace(/\s+/g, " ") }))
    // public input: plain, short, single-line text only (no links, markup or instruction-like phrasing)
    .filter((r) => usableQuestion(r.query) !== null)
    .filter((r) => r.impressions >= MIN_IMPRESSIONS && r.position > MIN_POSITION && r.position <= MAX_POSITION)
    .filter((r) => !terms.some((t) => r.query.toLowerCase().includes(t)))
    .filter((r) => { const k = r.query.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position)
    .slice(0, MAX_OPPORTUNITIES)
    .map((r) => ({ ...r, question: looksLikeQuestion(r.query) }));
}

export const gscQueryOpportunitiesTask: TaskModule = {
  taskId: TASK_ID,
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: GscQueryOpportunitiesInput) => {
        const gsc = ctx.clients.gsc;
        if (!gsc?.fetchTopQueries) {
          throw new Error(`${TASK_ID}: the Search Console client with fetchTopQueries is not configured on ctx.clients.gsc`);
        }
        const rows = await gsc.fetchTopQueries(input.siteUrl, { startDate: input.startDate, endDate: input.endDate }, 250);
        ctx.logger.info(`${TASK_ID}: fetched queries`, { siteUrl: input.siteUrl, rowCount: rows.length });
        return { rows, runId: input.runId, window: { startDate: input.startDate, endDate: input.endDate }, brandTerms: input.brandTerms };
      },
    },
    {
      name: "write",
      run: async (
        ctx: StepContext,
        input: { rows: GscQueryRow[]; runId: string; window: { startDate: string; endDate: string }; brandTerms: string[] }
      ) => {
        const chosen = selectOpportunities(input.rows, input.brandTerms);
        const touched: string[] = [];
        const now = new Date();

        for (const o of chosen) {
          const detail = JSON.stringify({
            query: o.query, clicks: o.clicks, impressions: o.impressions, ctr: o.ctr, position: o.position,
            question: o.question, window: input.window,
          });
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", TASK_ID)
            .where("finding_type", "=", FINDING_TYPE)
            .where("resolved_at", "is", null)
            .where(sql`lower(detail->>'query')`, "=", o.query.toLowerCase())
            .executeTakeFirst();
          if (existing) {
            await ctx.db.updateTable("findings").set({ detail, run_id: input.runId, last_seen_at: now }).where("id", "=", existing.id).execute();
            touched.push(existing.id);
          } else {
            const row = await ctx.db
              .insertInto("findings")
              .values({ tenant_id: ctx.tenantId, task_id: TASK_ID, run_id: input.runId, finding_type: FINDING_TYPE, severity: "info", entity_url: null, detail, first_seen_at: now, last_seen_at: now })
              .returning("id")
              .executeTakeFirstOrThrow();
            touched.push(row.id);
          }
        }

        // A query that is no longer an opportunity (it moved up, or lost its demand) stops being suggested. Only
        // when Search Console actually returned rows: an empty or failed fetch must never wipe the list.
        let resolved = 0;
        if (input.rows.length > 0) {
          let q = ctx.db
            .updateTable("findings")
            .set({ resolved_at: now })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", TASK_ID)
            .where("finding_type", "=", FINDING_TYPE)
            .where("resolved_at", "is", null);
          if (touched.length > 0) q = q.where("id", "not in", touched);
          resolved = Number((await q.executeTakeFirst()).numUpdatedRows);
        }

        ctx.logger.info(`${TASK_ID}: wrote opportunities`, { fetched: input.rows.length, opportunities: chosen.length, resolved });
        return { fetched: input.rows.length, opportunities: chosen.length, resolved };
      },
    },
  ],
};
