import { redirect } from "next/navigation";
import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { getCurrentUser } from "./auth";
import { listAccessibleBrands, type OrgRole } from "./auth-data";

export interface PilotTenant {
  id: string;
  name: string;
  role: OrgRole;
}

// THE authorization choke point: every page resolves its brand through here before it reads
// any data. Not signed in (or not a registered user) -> /login. Otherwise the oldest brand this
// person may open, with their role in it, or null when they have access to none. The tenant id
// never comes from the URL or a cookie, so a person cannot name a brand they are not granted.
export async function fetchPilotTenant(db: Kysely<Database>): Promise<PilotTenant | null> {
  const user = await getCurrentUser(db);
  if (!user) redirect("/login");
  const brands = await listAccessibleBrands(db, user.id);
  return brands[0] ?? null;
}
