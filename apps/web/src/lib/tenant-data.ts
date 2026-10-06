import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";

// Same pilot selection as fetchOverviewData: the earliest-created tenant.
export async function fetchPilotTenant(db: Kysely<Database>) {
  return (await db.selectFrom("tenants").select(["id", "name"]).orderBy("created_at", "asc").limit(1).execute())[0] ?? null;
}
