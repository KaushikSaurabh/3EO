import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { formatList, parseList } from "@3eo/db/src/property-lists.js";
import { canManageOrganization, type OrgRole } from "./auth-data";

// The app proposes official source sites for the article writer (trusted-source-discovery). Nothing is used until a
// person says yes. Yes adds it to the brand's trusted list; No remembers the refusal so it is not proposed again.

export const MAX_TRUSTED = 5;
const MAX_REJECTED = 100;

export interface SourceSuggestion { domain: string; official: boolean }
export type DecisionResult = "yes" | "no" | "forbidden" | "unknown" | "limit";

export const SOURCE_NOTICE: Record<DecisionResult, { ok: boolean; text: string }> = {
  yes: { ok: true, text: "Added. The article writer can now take facts from this site." },
  no: { ok: true, text: "Noted. This site will not be suggested again." },
  forbidden: { ok: false, text: "Your role cannot change the brand setup." },
  unknown: { ok: false, text: "That site is no longer in the suggestions." },
  limit: { ok: false, text: `A brand can have at most ${MAX_TRUSTED} trusted source sites. Remove one in the setup form first.` },
};
export const isDecisionResult = (v: unknown): v is DecisionResult => typeof v === "string" && Object.prototype.hasOwnProperty.call(SOURCE_NOTICE, v);

const parseSuggested = (detail: unknown): SourceSuggestion[] => {
  try {
    const d = (typeof detail === "string" ? JSON.parse(detail) : detail) as { suggested?: unknown };
    return (Array.isArray(d?.suggested) ? d.suggested : [])
      .filter((s: any) => s && typeof s.domain === "string")
      .map((s: any) => ({ domain: s.domain as string, official: s.official === true }));
  } catch { return []; }
};

/** The open proposals that are still undecided: not already trusted and not rejected. */
export async function fetchSourceSuggestions(db: Kysely<Database>, tenantId: string): Promise<SourceSuggestion[]> {
  return withTenant(db, tenantId, async (trx) => pending(trx, tenantId));
}

async function pending(trx: Kysely<Database>, tenantId: string): Promise<SourceSuggestion[]> {
  const row = await trx.selectFrom("findings").select("detail")
    .where("tenant_id", "=", tenantId).where("task_id", "=", "trusted-source-discovery").where("finding_type", "=", "trusted_source_suggestion").where("resolved_at", "is", null)
    .orderBy("last_seen_at", "desc").executeTakeFirst();
  if (!row) return [];
  const props = await trx.selectFrom("tenant_properties").select(["property_type", "property_id"])
    .where("tenant_id", "=", tenantId).where("provider", "=", "content").execute();
  const list = (type: string) => parseList(props.find((p) => p.property_type === type)?.property_id ?? "");
  const decided = new Set([...list("trusted_sources"), ...list("rejected_sources")]);
  return parseSuggested(row.detail).filter((s) => !decided.has(s.domain));
}

const writeList = async (trx: Kysely<Database>, tenantId: string, type: string, items: string[]) => {
  await trx.deleteFrom("tenant_properties").where("tenant_id", "=", tenantId).where("provider", "=", "content").where("property_type", "=", type).execute();
  if (items.length) await trx.insertInto("tenant_properties").values({ tenant_id: tenantId, provider: "content", property_type: type, property_id: formatList(items), verified_at: null }).execute();
};

// Owners and admins only. The role check is here, not only in the form, and the domain must be one that was actually
// proposed, so a forged post cannot add an arbitrary site.
export async function decideSourceSuggestion(db: Kysely<Database>, input: { tenantId: string; role: OrgRole; domain: string; decision: "yes" | "no" }): Promise<DecisionResult> {
  if (!canManageOrganization(input.role)) return "forbidden";
  return withTenant(db, input.tenantId, async (trx) => {
    if (!(await pending(trx, input.tenantId)).some((s) => s.domain === input.domain)) return "unknown";
    const props = await trx.selectFrom("tenant_properties").select(["property_type", "property_id"])
      .where("tenant_id", "=", input.tenantId).where("provider", "=", "content").execute();
    const list = (type: string) => parseList(props.find((p) => p.property_type === type)?.property_id ?? "");
    if (input.decision === "yes") {
      const trusted = list("trusted_sources");
      if (trusted.length >= MAX_TRUSTED) return "limit";
      await writeList(trx, input.tenantId, "trusted_sources", [...trusted, input.domain]);
      return "yes";
    }
    await writeList(trx, input.tenantId, "rejected_sources", [...list("rejected_sources"), input.domain].slice(-MAX_REJECTED));
    return "no";
  });
}
