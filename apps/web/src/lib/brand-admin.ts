import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { DEFAULT_TASKS } from "@3eo/db/src/default-tasks.js";
import { canManageOrganization, type OrgRole } from "./auth-data";

// Creating a brand. The organization comes from the brand the caller was authorized for, never from the form.
// A new brand has no schedules, so no check runs for it until someone starts them.

export const BRAND_NOTICE = {
  created: { ok: true, text: "Brand created. Nothing runs for it yet: open it from the brand menu at the top to finish its setup." },
  forbidden: { ok: false, text: "Your role cannot create a brand." },
  no_organization: { ok: false, text: "This brand is not in an organization yet." },
  invalid_name: { ok: false, text: "Give the brand a name of 2 to 80 characters." },
  invalid_site: { ok: false, text: "Enter the website address, for example https://example.com." },
  exists: { ok: false, text: "This organization already has a brand with that name." },
  deleted: { ok: true, text: "Brand deleted." },
  owner_only: { ok: false, text: "Only an owner can delete a brand." },
  not_found: { ok: false, text: "That brand is not in this organization." },
  current: { ok: false, text: "Switch to another brand first. The brand you are viewing cannot be deleted." },
  has_history: { ok: false, text: "This brand has run checks or holds results, so it cannot be deleted. Pause it instead." },
} as const;
export type BrandResult = keyof typeof BRAND_NOTICE;
export const isBrandResult = (v: unknown): v is BrandResult => typeof v === "string" && Object.prototype.hasOwnProperty.call(BRAND_NOTICE, v);

/** "example.com/" or "https://Example.com/path" becomes "https://example.com". Only public http(s) addresses. */
export function normalizeSite(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 200 || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase();
    if (url.username || url.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
    return `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
  } catch { return null; }
}

export async function createBrand(db: Kysely<Database>, input: { tenantId: string; role: OrgRole; name: string; site: string }): Promise<{ result: BrandResult; id?: string }> {
  if (!canManageOrganization(input.role)) return { result: "forbidden" };
  const current = await db.selectFrom("tenants").select("organization_id").where("id", "=", input.tenantId).executeTakeFirst();
  if (!current?.organization_id) return { result: "no_organization" };
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return { result: "invalid_name" };
  const site = normalizeSite(input.site);
  if (!site) return { result: "invalid_site" };
  const taken = await db.selectFrom("tenants").select("id").where("organization_id", "=", current.organization_id)
    .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase())).executeTakeFirst();
  if (taken) return { result: "exists" };

  const brand = await db.insertInto("tenants").values({ name, organization_id: current.organization_id }).returning("id").executeTakeFirstOrThrow();
  // The site address is brand-scoped data, so it is written inside that brand's own scope.
  await withTenant(db, brand.id, (trx) => trx.insertInto("tenant_properties").values({ tenant_id: brand.id, provider: "site", property_type: "base_url", property_id: site }).execute());
  return { result: "created", id: brand.id };
}

// ---- Connecting a brand, starting its checks, pausing it ----

export const SETUP_NOTICE = {
  connections_saved: { ok: true, text: "Connections saved. Checks use them from their next run." },
  started: { ok: true, text: "Checks started. The first results arrive after the next scheduled run." },
  already_started: { ok: true, text: "This brand's checks are already running." },
  paused: { ok: true, text: "Brand paused. No check runs for it, and everything collected so far is kept." },
  resumed: { ok: true, text: "Brand resumed. Its checks run again from their next scheduled time." },
  forbidden: { ok: false, text: "Your role cannot change this brand's setup." },
  invalid_site: { ok: false, text: "Enter the website address, for example https://example.com." },
  invalid_sitemap: { ok: false, text: "Enter the full sitemap address, for example https://example.com/sitemap.xml, or leave it empty." },
  invalid_search_console: { ok: false, text: "Enter the Search Console property as it appears in Google: sc-domain:example.com or https://example.com/. Leave it empty if it is not connected yet." },
  invalid_ga4: { ok: false, text: "Enter the GA4 property ID, a number such as 123456789. Leave it empty if it is not connected yet." },
  no_site: { ok: false, text: "Save the website address before starting checks." },
} as const;
export type SetupResult = keyof typeof SETUP_NOTICE;
export const isSetupResult = (v: unknown): v is SetupResult => typeof v === "string" && Object.prototype.hasOwnProperty.call(SETUP_NOTICE, v);

/** A Search Console property as Google names it: a domain property, or an address prefix ending in a slash. */
export function normalizeSearchConsole(input: string): string | null {
  const raw = input.trim();
  const domain = /^sc-domain:([a-z0-9.-]+\.[a-z]{2,})$/i.exec(raw);
  if (domain) return `sc-domain:${domain[1]!.toLowerCase()}`;
  if (!/^https?:\/\//i.test(raw)) return null;
  const site = normalizeSite(raw);
  return site ? `${site}/` : null;
}

/** "123456789" or "properties/123456789" becomes "properties/123456789". */
export function normalizeGa4(input: string): string | null {
  const match = /^(?:properties\/)?(\d{4,15})$/.exec(input.trim());
  return match ? `properties/${match[1]}` : null;
}

/** A full http(s) address of a sitemap file. */
export function normalizeSitemap(input: string): string | null {
  const raw = input.trim();
  if (!/^https?:\/\//i.test(raw) || raw.length > 300 || /\s/.test(raw) || !normalizeSite(raw)) return null;
  try { const url = new URL(raw); return url.pathname.length > 1 ? url.toString() : null; } catch { return null; }
}

export interface ConnectionsInput { site: string; sitemap: string; searchConsole: string; ga4: string }

export async function saveConnections(db: Kysely<Database>, input: { tenantId: string; role: OrgRole } & ConnectionsInput): Promise<SetupResult> {
  if (!canManageOrganization(input.role)) return "forbidden";
  const site = normalizeSite(input.site);
  if (!site) return "invalid_site";
  // Empty means "not connected", which is allowed; anything typed must be valid.
  const optional = <T>(value: string, parse: (v: string) => T | null): T | null | undefined => (value.trim() ? parse(value) ?? undefined : null);
  const sitemap = optional(input.sitemap, normalizeSitemap), searchConsole = optional(input.searchConsole, normalizeSearchConsole), ga4 = optional(input.ga4, normalizeGa4);
  if (sitemap === undefined) return "invalid_sitemap";
  if (searchConsole === undefined) return "invalid_search_console";
  if (ga4 === undefined) return "invalid_ga4";

  const settings: Array<[provider: string, type: string, value: string | null]> = [["site", "base_url", site], ["site", "sitemap_url", sitemap], ["gsc", "site_url", searchConsole], ["ga4", "property_id", ga4]];
  await withTenant(db, input.tenantId, async (trx) => {
    for (const [provider, property_type, value] of settings) {
      // One value per setting: the old one is removed, then the new one written (an empty field clears it).
      await trx.deleteFrom("tenant_properties").where("tenant_id", "=", input.tenantId).where("provider", "=", provider).where("property_type", "=", property_type).execute();
      if (value) await trx.insertInto("tenant_properties").values({ tenant_id: input.tenantId, provider, property_type, property_id: value }).execute();
    }
  });
  return "connections_saved";
}

/** Puts the standard checks on a schedule for a brand that has none. Does nothing to a brand already running. */
export async function startChecks(db: Kysely<Database>, input: { tenantId: string; role: OrgRole }): Promise<SetupResult> {
  if (!canManageOrganization(input.role)) return "forbidden";
  return withTenant(db, input.tenantId, async (trx) => {
    const site = await trx.selectFrom("tenant_properties").select("id").where("tenant_id", "=", input.tenantId).where("provider", "=", "site").where("property_type", "=", "base_url").executeTakeFirst();
    if (!site) return "no_site";
    const existing = await trx.selectFrom("tenant_task_schedules").select("task_id").where("tenant_id", "=", input.tenantId).execute();
    if (existing.length) return "already_started";
    // Only checks the system knows: a name missing from the catalogue is skipped, never invented.
    const known = new Set((await trx.selectFrom("tasks").select("task_id").where("task_id", "in", DEFAULT_TASKS.map((t) => t.task_id)).execute()).map((t) => t.task_id));
    const rows = DEFAULT_TASKS.filter((t) => known.has(t.task_id)).map((t) => ({ tenant_id: input.tenantId, task_id: t.task_id, cadence: t.cadence, timezone: "UTC", next_run_at: new Date() }));
    if (rows.length) await trx.insertInto("tenant_task_schedules").values(rows).onConflict((oc) => oc.columns(["tenant_id", "task_id"]).doNothing()).execute();
    return "started";
  });
}

export async function setPaused(db: Kysely<Database>, input: { tenantId: string; role: OrgRole; paused: boolean }): Promise<SetupResult> {
  if (!canManageOrganization(input.role)) return "forbidden";
  await db.updateTable("tenants").set({ suspend_at: input.paused ? new Date() : null }).where("id", "=", input.tenantId).execute();
  return input.paused ? "paused" : "resumed";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// What a brand accumulates once it has run. Any row in any of these means it has history worth keeping.
const HISTORY_TABLES = ["runs", "job_run_steps", "metrics", "findings", "artifacts"] as const;

/**
 * Removes a brand created by mistake: only by an owner, only a brand in the caller's organization, never the
 * brand being viewed, and only one that has never run a check and holds no results. A brand with history is
 * paused, not deleted.
 */
export async function deleteBrand(db: Kysely<Database>, input: { tenantId: string; role: OrgRole; brandId: string }): Promise<BrandResult> {
  if (input.role !== "owner") return "owner_only";
  if (!UUID.test(input.brandId)) return "not_found";
  if (input.brandId === input.tenantId) return "current";
  const current = await db.selectFrom("tenants").select("organization_id").where("id", "=", input.tenantId).executeTakeFirst();
  if (!current?.organization_id) return "no_organization";
  const brand = await db.selectFrom("tenants").select("id").where("id", "=", input.brandId).where("organization_id", "=", current.organization_id).executeTakeFirst();
  if (!brand) return "not_found";

  return db.transaction().execute(async (trx): Promise<BrandResult> => {
    // The brand's own rows sit behind row-level security, so they are read and removed inside its scope.
    await sql`select set_config('app.current_tenant_id', ${brand.id}, true)`.execute(trx);
    for (const table of HISTORY_TABLES) {
      const held = await trx.selectFrom(table).select((eb) => eb.fn.countAll<string>().as("n")).where("tenant_id", "=", brand.id).executeTakeFirstOrThrow();
      if (Number(held.n) > 0) return "has_history";
    }
    await trx.deleteFrom("member_brand_access").where("tenant_id", "=", brand.id).execute();
    await trx.deleteFrom("tenant_task_schedules").where("tenant_id", "=", brand.id).execute();
    await trx.deleteFrom("tenant_properties").where("tenant_id", "=", brand.id).execute();
    await trx.deleteFrom("tenants").where("id", "=", brand.id).where("organization_id", "=", current.organization_id).execute();
    return "deleted";
  });
}
