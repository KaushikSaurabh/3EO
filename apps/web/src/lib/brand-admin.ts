import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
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
