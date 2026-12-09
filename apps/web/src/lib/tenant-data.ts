import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { getCurrentUser } from "./auth";
import { listAccessibleBrands, type AccessibleBrand, type OrgRole } from "./auth-data";

export interface PilotTenant {
  id: string;
  name: string;
  role: OrgRole;
}

/** Remembers which brand a person last chose. It is a preference only: see pickBrand. */
export const BRAND_COOKIE = "brand";

/**
 * The brand to show: the remembered one when it is among the brands this person may open, otherwise their
 * oldest. A remembered id that is not in the list (a brand they lost, or one typed into the cookie by hand)
 * is ignored, so the cookie can never open a brand the membership tables do not grant.
 */
export function pickBrand<T extends { id: string }>(allowed: T[], remembered: string | undefined): T | null {
  return allowed.find((brand) => brand.id === remembered) ?? allowed[0] ?? null;
}

async function allowedBrands(db: Kysely<Database>): Promise<{ brands: AccessibleBrand[]; remembered: string | undefined }> {
  const user = await getCurrentUser(db);
  if (!user) redirect("/login");
  return { brands: await listAccessibleBrands(db, user.id), remembered: (await cookies()).get(BRAND_COOKIE)?.value };
}

// THE authorization choke point: every page resolves its brand through here before it reads
// any data. Not signed in (or not a registered user) -> /login. Otherwise a brand this person may
// open, with their role in it, or null when they have access to none. The brand always comes from
// the membership tables; the URL never names it, and the cookie only chooses among granted brands.
export async function fetchPilotTenant(db: Kysely<Database>): Promise<PilotTenant | null> {
  const { brands, remembered } = await allowedBrands(db);
  return pickBrand(brands, remembered);
}

/** For the brand switcher: every brand this person may open, and the one being shown. */
export async function fetchBrandChoices(db: Kysely<Database>): Promise<{ current: PilotTenant | null; brands: Array<{ id: string; name: string }> }> {
  const { brands, remembered } = await allowedBrands(db);
  return { current: pickBrand(brands, remembered), brands: brands.map(({ id, name }) => ({ id, name })) };
}
