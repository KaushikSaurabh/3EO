import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { parseList } from "@3eo/db/src/property-lists.js";
import type { OrgRole } from "./auth-data";
import { canApprove } from "./artifact-approval";

// A person asks for an article (a topic), the runner's article-writer task writes it. The web app never
// runs the task: it only records the request, within the brand's monthly cap.

// Same people who can approve drafts can ask for them (owner, admin, editor).
export const canRequestArticle = canApprove;

export const ARTICLE_STATUS_LABEL: Record<string, string> = {
  requested: "Waiting to be written",
  generating: "Being written now",
  done: "Written, ready to review",
  failed: "Could not be written",
  cancelled: "Cancelled",
};

// Fixed messages by code. Only the code travels in a URL (never reflected text).
export const ARTICLE_NOTICE = {
  requested: { ok: true, text: "Requested. The article is written at the next scheduled run, up to 8 hours from now, and then appears here and in Studio for review." },
  forbidden: { ok: false, text: "Your role cannot request articles." },
  cap_reached: { ok: false, text: "This brand has used all its articles for the month. The count resets on the first of next month." },
  duplicate: { ok: false, text: "That topic is already waiting to be written." },
  topic_short: { ok: false, text: "Describe the topic in a few more words (at least 8 characters)." },
  topic_long: { ok: false, text: "Keep the topic under 200 characters." },
  topic_invalid: { ok: false, text: "The topic has characters that are not allowed. Use plain text on one line." },
  cancelled: { ok: true, text: "Cancelled. That article no longer counts against this month." },
  retried: { ok: true, text: "Requested again. The article is written at the next scheduled run." },
  not_allowed: { ok: false, text: "That request has already started or finished, so it cannot be changed." },
  not_found: { ok: false, text: "That request could not be found." },
} as const;
export type ArticleNoticeCode = keyof typeof ARTICLE_NOTICE;
export const isArticleNoticeCode = (v: unknown): v is ArticleNoticeCode => typeof v === "string" && Object.prototype.hasOwnProperty.call(ARTICLE_NOTICE, v);

export type TopicCheck = { ok: true; topic: string } | { ok: false; code: "topic_short" | "topic_long" | "topic_invalid" };

export function validateTopic(raw: string): TopicCheck {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw.replace(/[\t\r\n]+/g, " "))) return { ok: false, code: "topic_invalid" };
  const topic = raw.replace(/\s+/g, " ").trim();
  if (topic.length < 8) return { ok: false, code: "topic_short" };
  if (topic.length > 200) return { ok: false, code: "topic_long" };
  return { ok: true, topic };
}

/** First instant of the current calendar month, UTC. The cap resets then. */
export function monthStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export interface ArticleUsage { used: number; cap: number; remaining: number; monthLabel: string }

// Requests that count against the cap: waiting, being written, or written. A failed or cancelled request does
// not: if the app could not deliver, the person has not used an article.
const COUNTED = ["requested", "generating", "done"] as const;

async function usageIn(trx: Kysely<Database>, tenantId: string, now: Date): Promise<ArticleUsage> {
  const tenant = await trx.selectFrom("tenants").select("monthly_article_cap").where("id", "=", tenantId).executeTakeFirstOrThrow();
  const row = await trx
    .selectFrom("article_requests")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("tenant_id", "=", tenantId)
    .where("status", "in", [...COUNTED])
    .where("requested_at", ">=", monthStart(now))
    .executeTakeFirstOrThrow();
  const used = Number(row.n);
  return {
    used, cap: tenant.monthly_article_cap, remaining: Math.max(0, tenant.monthly_article_cap - used),
    monthLabel: now.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

export function fetchArticleUsage(db: Kysely<Database>, tenantId: string, now = new Date()) {
  return withTenant(db, tenantId, (trx) => usageIn(trx, tenantId, now));
}

export type RequestResult = { status: "requested" } | { status: "forbidden" } | { status: "cap_reached" } | { status: "duplicate" } | { status: "invalid"; code: "topic_short" | "topic_long" | "topic_invalid" };

// The role check and the cap live HERE, not only in the form. The brand row is locked (FOR UPDATE) for the
// length of the transaction, so two people taking the last slot at once are serialized: one gets it, the
// other is told the cap is reached.
export async function requestArticle(
  db: Kysely<Database>,
  input: { tenantId: string; userId: string; role: OrgRole; topic: string; source: "suggested" | "custom"; now?: Date }
): Promise<RequestResult> {
  if (!canRequestArticle(input.role)) return { status: "forbidden" };
  const check = validateTopic(input.topic);
  if (!check.ok) return { status: "invalid", code: check.code };
  const now = input.now ?? new Date();

  return withTenant(db, input.tenantId, async (trx) => {
    await trx.selectFrom("tenants").select("id").where("id", "=", input.tenantId).forUpdate().executeTakeFirstOrThrow();
    const open = await trx
      .selectFrom("article_requests")
      .select("topic")
      .where("tenant_id", "=", input.tenantId)
      .where("status", "in", ["requested", "generating"])
      .execute();
    if (open.some((r) => r.topic.toLowerCase() === check.topic.toLowerCase())) return { status: "duplicate" } as const;
    const usage = await usageIn(trx, input.tenantId, now);
    if (usage.remaining <= 0) return { status: "cap_reached" } as const;
    await trx.insertInto("article_requests").values({ tenant_id: input.tenantId, topic: check.topic, topic_source: input.source, requested_by: input.userId }).execute();
    return { status: "requested" } as const;
  });
}

export type ChangeResult = { status: "cancelled" | "retried" | "forbidden" | "not_found" | "not_allowed" | "cap_reached" | "duplicate" };

// Only a request that has not started can be cancelled (a request being written cannot be taken back). The status
// check is part of the UPDATE, so a request the runner claims at the same moment is simply not cancelled.
export async function cancelArticleRequest(
  db: Kysely<Database>,
  input: { tenantId: string; role: OrgRole; requestId: string }
): Promise<ChangeResult> {
  if (!canRequestArticle(input.role)) return { status: "forbidden" };
  return withTenant(db, input.tenantId, async (trx) => {
    // While the runner writes an article it holds an uncommitted lock on that request's row (its whole step is one
    // transaction, minutes long), and this page still shows the request as waiting. Do not queue behind it until the
    // database's 2 minute statement limit: give up after 2 seconds and report that it has already started.
    await sql`SET LOCAL lock_timeout = '2s'`.execute(trx);
    let res;
    try {
      res = await trx
        .updateTable("article_requests")
        .set({ status: "cancelled", finished_at: new Date() })
        .where("id", "=", input.requestId)
        .where("tenant_id", "=", input.tenantId)
        .where("status", "=", "requested")
        .executeTakeFirst();
    } catch (err) {
      if ((err as { code?: string }).code === "55P03") return { status: "not_allowed" } as const; // lock_not_available
      throw err;
    }
    if (Number(res.numUpdatedRows) > 0) return { status: "cancelled" } as const;
    const exists = await trx.selectFrom("article_requests").select("id").where("id", "=", input.requestId).where("tenant_id", "=", input.tenantId).executeTakeFirst();
    return { status: exists ? "not_allowed" : "not_found" } as const;
  });
}

// A failed request did not use an article, so trying again takes a fresh slot: same cap check, same lock. Its date
// resets to now so a failure from last month cannot be used to get around this month's cap.
export async function retryArticleRequest(
  db: Kysely<Database>,
  input: { tenantId: string; role: OrgRole; requestId: string; now?: Date }
): Promise<ChangeResult> {
  if (!canRequestArticle(input.role)) return { status: "forbidden" };
  const now = input.now ?? new Date();
  return withTenant(db, input.tenantId, async (trx) => {
    await trx.selectFrom("tenants").select("id").where("id", "=", input.tenantId).forUpdate().executeTakeFirstOrThrow();
    const row = await trx.selectFrom("article_requests").select(["topic", "status"]).where("id", "=", input.requestId).where("tenant_id", "=", input.tenantId).executeTakeFirst();
    if (!row) return { status: "not_found" } as const;
    if (row.status !== "failed") return { status: "not_allowed" } as const;
    const open = await trx.selectFrom("article_requests").select("topic").where("tenant_id", "=", input.tenantId).where("status", "in", ["requested", "generating"]).execute();
    if (open.some((r) => r.topic.toLowerCase() === row.topic.toLowerCase())) return { status: "duplicate" } as const;
    if ((await usageIn(trx, input.tenantId, now)).remaining <= 0) return { status: "cap_reached" } as const;
    await trx
      .updateTable("article_requests")
      .set({ status: "requested", requested_at: now, started_at: null, finished_at: null, error: null })
      .where("id", "=", input.requestId)
      .execute();
    return { status: "retried" } as const;
  });
}

export interface ArticleRequestRow {
  id: string; topic: string; status: string; requestedAt: Date; requestedBy: string | null; artifactId: string | null; error: string | null;
}

export function fetchArticleRequests(db: Kysely<Database>, tenantId: string, limit = 25): Promise<ArticleRequestRow[]> {
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx
      .selectFrom("article_requests as r")
      .leftJoin("users as u", "u.id", "r.requested_by")
      .select(["r.id", "r.topic", "r.status", "r.requested_at", "u.email as requestedBy", "r.artifact_id", "r.error"])
      .where("r.tenant_id", "=", tenantId)
      .orderBy("r.requested_at", "desc")
      .limit(limit)
      .execute();
    return rows.map((r) => ({ id: r.id, topic: r.topic, status: r.status, requestedAt: r.requested_at, requestedBy: r.requestedBy, artifactId: r.artifact_id, error: r.error }));
  });
}

export type TopicSource = "search" | "research" | "prompt" | "keyword";
export interface TopicSuggestion { topic: string; source: TopicSource; label: string }
export const SOURCE_LABEL: Record<TopicSource, string> = {
  search: "From a search where your site already appears",
  research: "From the app's research on your niche",
  prompt: "From a question you track in AI answers",
  keyword: "From your target keywords",
};

// Real search data leads: it is the only source that reflects what people actually search to find this site.
const PER_SOURCE: Record<TopicSource, number> = { search: 3, research: 2, prompt: 2, keyword: 2 };

// Suggestions come from what the app has LEARNED and been given: the searches where the site already appears but
// sits off the first page (weekly Search Console review), its niche research (questions people ask in this field),
// the AI-answer prompts the brand tracks, and the brand's target keywords.
export function fetchTopicSuggestions(db: Kysely<Database>, tenantId: string): Promise<TopicSuggestion[]> {
  return withTenant(db, tenantId, async (trx) => {
    const props = await trx.selectFrom("tenant_properties").select(["provider", "property_type", "property_id"]).where("tenant_id", "=", tenantId).execute();
    const prop = (p: string, t: string) => props.find((x) => x.provider === p && x.property_type === t)?.property_id ?? "";

    const finding = await trx
      .selectFrom("findings").select("detail")
      .where("tenant_id", "=", tenantId).where("task_id", "=", "ai-citation-setup-suggestion").where("resolved_at", "is", null)
      .orderBy("last_seen_at", "desc").executeTakeFirst();
    let niche: string[] = [];
    try {
      const d = finding ? (typeof finding.detail === "string" ? JSON.parse(finding.detail) : finding.detail) as { nicheQueries?: unknown } : null;
      niche = (Array.isArray(d?.nicheQueries) ? d!.nicheQueries : []).map((q: any) => q?.query).filter((q: unknown): q is string => typeof q === "string");
    } catch { /* malformed research is simply not offered */ }

    const taken = await trx
      .selectFrom("article_requests").select("topic")
      .where("tenant_id", "=", tenantId).where("status", "in", ["requested", "generating", "done"]).execute();
    const takenSet = new Set(taken.map((r) => r.topic.toLowerCase()));

    // Searches where the site already appears. Labelled with the real numbers so the person can judge the opportunity.
    const searchRows = await trx
      .selectFrom("findings").select("detail")
      .where("tenant_id", "=", tenantId).where("task_id", "=", "gsc-query-opportunities").where("resolved_at", "is", null)
      .orderBy(sql`(detail->>'impressions')::numeric`, "desc").limit(15).execute();
    const searches = searchRows.flatMap((r) => {
      try {
        const d = (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as { query?: unknown; impressions?: unknown; position?: unknown };
        if (typeof d.query !== "string") return [];
        const note = typeof d.impressions === "number" && typeof d.position === "number"
          ? ` (${d.impressions.toLocaleString("en-US")} impressions, average position ${d.position.toFixed(1)})` : "";
        return [{ query: d.query, note }];
      } catch { return []; }
    });
    const searchNote = new Map(searches.map((s) => [s.query.toLowerCase(), s.note]));

    const clean = (list: string[], source: TopicSource): TopicSuggestion[] => {
      const seen = new Set<string>();
      return list.flatMap((raw) => {
        const check = validateTopic(raw);
        if (!check.ok) return [];
        // Model-written research often arrives all lowercase; start the topic with a capital. Duplicate and
        // "already requested" checks ignore case, so this never hides or repeats a topic.
        const topic = check.topic.charAt(0).toUpperCase() + check.topic.slice(1);
        const key = topic.toLowerCase();
        if (takenSet.has(key) || seen.has(key)) return [];
        seen.add(key);
        return [{ topic, source, label: SOURCE_LABEL[source] + (source === "search" ? searchNote.get(check.topic.toLowerCase()) ?? "" : "") }];
      }).slice(0, PER_SOURCE[source]);
    };
    const groups = [clean(searches.map((s) => s.query), "search"), clean(niche, "research"), clean(parseList(prop("ai", "tracked_prompts")), "prompt"), clean(parseList(prop("seo", "target_keywords")), "keyword")];
    // interleave so the first suggestions show variety instead of three from one source
    const out: TopicSuggestion[] = [];
    for (let i = 0; i < 3; i++) for (const g of groups) if (g[i]) out.push(g[i]!);
    const seen = new Set<string>();
    return out.filter((s) => (seen.has(s.topic.toLowerCase()) ? false : (seen.add(s.topic.toLowerCase()), true)));
  });
}
