import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { formatList, parseList } from "@3eo/db/src/property-lists.js";
import { canManageOrganization, type OrgRole } from "./auth-data";

// The AI platforms the capture code can query (packages/integrations/src/cdp-capture.ts).
// All are offered; the person decides which to track. Plan/subscription limits do not exist yet,
// so availability is the only gate today and is shown as a note, never hidden.
export const AI_PLATFORMS: ReadonlyArray<{ id: string; label: string; note?: string }> = [
  { id: "chatgpt", label: "ChatGPT" },
  { id: "claude", label: "Claude" },
  { id: "perplexity", label: "Perplexity" },
  { id: "google-ai-mode", label: "Google AI Mode" },
  { id: "copilot", label: "Microsoft Copilot", note: "Capture is not live-verified yet" },
  { id: "grok", label: "Grok", note: "Capture is not live-verified yet" },
];

export interface SetupValue {
  brandNames: string[];
  competitors: Array<{ name: string; domain: string }>;
  prompts: string[];
  platforms: string[];
  /** Sites the article writer may take facts from (domains). Empty = it writes no specific facts. */
  trustedSources?: string[];
}

// Fixed messages, looked up by code. The code is the only thing that travels in a URL: the page
// never reflects free text from the query string (that would let a crafted link put chosen words
// into a trusted-looking alert).
export const SETUP_ERROR = {
  no_brand_name: "Enter the complete brand name.",
  brand_names_limit: "Use at most 10 brand names of up to 80 characters each.",
  competitor_name: "A competitor name is not valid.",
  competitor_domain: "A competitor domain is not valid.",
  competitors_limit: "Use at most 15 competitors.",
  no_prompt: "Choose or enter at least one prompt to track.",
  prompts_limit: "Track at most 25 prompts.",
  prompt_length: "Each prompt must be 8 to 300 characters on one line.",
  no_platform: "Choose at least one AI platform.",
  trusted_source_domain: "A trusted source site is not a valid domain. Use names like ugcnet.nta.ac.in, one per line.",
  trusted_sources_limit: "Use at most 5 trusted source sites.",
} as const;
export type SetupErrorCode = keyof typeof SETUP_ERROR;
export const isSetupErrorCode = (value: unknown): value is SetupErrorCode => typeof value === "string" && Object.prototype.hasOwnProperty.call(SETUP_ERROR, value);
const fail = (code: SetupErrorCode) => ({ ok: false as const, code, error: SETUP_ERROR[code] });

export type SetupParse = { ok: true; value: SetupValue } | { ok: false; code: SetupErrorCode; error: string };

const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const uniqueBy = <T>(items: T[], key: (item: T) => string) => {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(key(item)) ? false : (seen.add(key(item)), true)));
};
const lines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0] ?? "";
}

export function validateSetup(input: SetupValue): SetupParse {
  const brandNames = uniqueBy(input.brandNames.map((n) => n.trim()).filter(Boolean), (n) => n.toLowerCase());
  if (brandNames.length < 1) return fail("no_brand_name");
  if (brandNames.length > 10 || brandNames.some((n) => n.length > 80)) return fail("brand_names_limit");

  const competitors: SetupValue["competitors"] = [];
  for (const c of input.competitors) {
    const name = c.name.trim();
    const domain = normalizeDomain(c.domain);
    if (!name || name.length > 80 || /[|\r\n]/.test(name)) return fail("competitor_name");
    if (!DOMAIN.test(domain) || domain.length > 120) return fail("competitor_domain");
    competitors.push({ name, domain });
  }
  const competitorsUnique = uniqueBy(competitors, (c) => c.domain);
  if (competitorsUnique.length > 15) return fail("competitors_limit");

  const prompts = uniqueBy(input.prompts.map((p) => p.trim()).filter(Boolean), (p) => p.toLowerCase());
  if (prompts.length < 1) return fail("no_prompt");
  if (prompts.length > 25) return fail("prompts_limit");
  if (prompts.some((p) => p.length < 8 || p.length > 300 || /[\r\n]/.test(p))) return fail("prompt_length");

  const known = new Set(AI_PLATFORMS.map((p) => p.id));
  const platforms = uniqueBy(input.platforms.filter((p) => known.has(p)), (p) => p);
  if (platforms.length < 1) return fail("no_platform");

  const trustedSources: string[] = [];
  for (const raw of input.trustedSources ?? []) {
    const domain = normalizeDomain(raw);
    if (!DOMAIN.test(domain) || domain.length > 120) return fail("trusted_source_domain");
    if (!trustedSources.includes(domain)) trustedSources.push(domain);
  }
  if (trustedSources.length > 5) return fail("trusted_sources_limit");

  return { ok: true, value: { brandNames, competitors: competitorsUnique, prompts, platforms, trustedSources } };
}

// "Name | domain.com" per line.
function parseCompetitorLine(line: string): { name: string; domain: string } {
  const at = line.lastIndexOf("|");
  return at === -1 ? { name: line, domain: "" } : { name: line.slice(0, at), domain: line.slice(at + 1) };
}

export function parseSetupForm(form: Pick<FormData, "get" | "getAll">): SetupValue {
  const text = (name: string) => String(form.get(name) ?? "");
  const checked = (name: string) => form.getAll(name).map(String);
  return {
    brandNames: lines(text("brandNames")),
    competitors: [...checked("competitor"), ...lines(text("competitorExtra"))].map(parseCompetitorLine),
    prompts: [...checked("prompt"), ...lines(text("promptExtra"))],
    platforms: checked("platform"),
    trustedSources: lines(text("trustedSources")),
  };
}

export type SaveResult = { status: "saved" } | { status: "forbidden" } | { status: "invalid"; code: SetupErrorCode; error: string };

// Owners and admins only (Brand settings in the planned role matrix). The role check is here,
// not only in the form, so a crafted request from an editor or viewer fails too.
export async function saveBrandSetup(db: Kysely<Database>, input: { tenantId: string; role: OrgRole; value: SetupValue }): Promise<SaveResult> {
  if (!canManageOrganization(input.role)) return { status: "forbidden" };
  const checked = validateSetup(input.value);
  if (!checked.ok) return { status: "invalid", code: checked.code, error: checked.error };
  const v = checked.value;

  const rows: Array<[string, string, string]> = [
    ["brand", "name", formatList(v.brandNames)],
    ["seo", "competitor_domains", v.competitors.map((c) => c.domain).join(",")],
    ["seo", "competitor_names", formatList(v.competitors.map((c) => c.name))],
    ["ai", "tracked_prompts", formatList(v.prompts)],
    ["ai", "tracked_platforms", v.platforms.join(",")],
    ["content", "trusted_sources", formatList(v.trustedSources ?? [])],
  ];

  await withTenant(db, input.tenantId, async (trx) => {
    for (const [provider, type, value] of rows) {
      await trx.deleteFrom("tenant_properties").where("tenant_id", "=", input.tenantId).where("provider", "=", provider).where("property_type", "=", type).execute();
      // An empty list is "not set", never an empty-string row the runner would read as configured.
      if (value.trim()) await trx.insertInto("tenant_properties").values({ tenant_id: input.tenantId, provider, property_type: type, property_id: value, verified_at: null }).execute();
    }
  });
  return { status: "saved" };
}

export interface SetupDraft {
  hasSuggestion: boolean;
  brandNames: string;
  competitors: Array<{ name: string; domain: string; checked: boolean; suggested: boolean }>;
  prompts: Array<{ prompt: string; checked: boolean; suggested: boolean }>;
  platforms: Array<{ id: string; label: string; note?: string; checked: boolean }>;
  trustedSources: string;
}

interface Suggestion { aliases: string[]; competitors: Array<{ name: string; domains: string[] }>; prompts: string[] }

// The app researched these (ai-citation-setup-suggestion). Defensive on purpose: the detail is
// LLM-produced JSON, so anything of the wrong shape is dropped rather than trusted.
export async function fetchSuggestion(db: Kysely<Database>, tenantId: string): Promise<Suggestion | null> {
  return withTenant(db, tenantId, async (trx) => {
    const row = await trx
      .selectFrom("findings")
      .select("detail")
      .where("tenant_id", "=", tenantId)
      .where("task_id", "=", "ai-citation-setup-suggestion")
      .where("finding_type", "=", "ai_citation_setup_suggestion")
      .where("resolved_at", "is", null)
      .orderBy("last_seen_at", "desc")
      .executeTakeFirst();
    if (!row) return null;
    let d: any;
    try { d = typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail; } catch { return null; }
    const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []);
    return {
      aliases: strs(d?.aliases),
      competitors: (Array.isArray(d?.competitors) ? d.competitors : [])
        .filter((c: any) => c && typeof c.name === "string")
        .map((c: any) => ({ name: c.name as string, domains: strs(c.domains) })),
      prompts: (Array.isArray(d?.suggestedPrompts) ? d.suggestedPrompts : []).map((p: any) => p?.prompt).filter((p: unknown): p is string => typeof p === "string"),
    };
  });
}

export async function fetchSavedSetup(db: Kysely<Database>, tenantId: string) {
  return withTenant(db, tenantId, async (trx) => {
    const props = await trx.selectFrom("tenant_properties").select(["provider", "property_type", "property_id"]).where("tenant_id", "=", tenantId).execute();
    const get = (p: string, t: string) => props.find((x) => x.provider === p && x.property_type === t)?.property_id;
    const names = parseList(get("seo", "competitor_names") ?? "");
    const domains = parseList(get("seo", "competitor_domains") ?? "");
    return {
      brandNames: parseList(get("brand", "name") ?? ""),
      competitors: domains.map((domain, i) => ({ name: names[i] ?? domain, domain })),
      prompts: parseList(get("ai", "tracked_prompts") ?? ""),
      platforms: parseList(get("ai", "tracked_platforms") ?? ""),
      trustedSources: parseList(get("content", "trusted_sources") ?? ""),
    };
  });
}

// What the review form shows: saved values first (checked), then the app's suggestions. When nothing
// is saved yet the suggestions start checked, so one explicit Save is the person's agreement.
export function buildSetupDraft(saved: Awaited<ReturnType<typeof fetchSavedSetup>>, suggestion: Suggestion | null): SetupDraft {
  const none = (a: unknown[]) => a.length === 0;
  const suggestedCompetitors = (suggestion?.competitors ?? []).flatMap((c) => c.domains.slice(0, 1).map((d) => ({ name: c.name, domain: normalizeDomain(d) }))).filter((c) => DOMAIN.test(c.domain));
  const competitors = uniqueBy(
    [...saved.competitors.map((c) => ({ ...c, checked: true, suggested: false })), ...suggestedCompetitors.map((c) => ({ ...c, checked: none(saved.competitors), suggested: true }))],
    (c) => c.domain,
  );
  const prompts = uniqueBy(
    [...saved.prompts.map((prompt) => ({ prompt, checked: true, suggested: false })), ...(suggestion?.prompts ?? []).map((prompt) => ({ prompt, checked: none(saved.prompts), suggested: true }))],
    (p) => p.prompt.toLowerCase(),
  );
  const brandNames = saved.brandNames.length ? saved.brandNames : uniqueBy((suggestion?.aliases ?? []).map((a) => a.trim()).filter(Boolean), (a) => a.toLowerCase());
  return {
    hasSuggestion: !!suggestion,
    brandNames: brandNames.join("\n"),
    competitors,
    prompts,
    trustedSources: (saved.trustedSources ?? []).join("\n"),
    platforms: AI_PLATFORMS.map((p) => ({ ...p, checked: saved.platforms.length ? saved.platforms.includes(p.id) : true })),
  };
}
