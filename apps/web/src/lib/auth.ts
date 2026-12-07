import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { findUserByAuthId, type AppUser } from "./auth-data";
import { getClaims } from "./supabase/server";

// The signed-in, REGISTERED person for this request, or null. A valid Supabase session
// alone is not enough: the identity must be bound to a row in `users` (see linkAuthUser).
export async function getCurrentUser(db: Kysely<Database>): Promise<AppUser | null> {
  const claims = await getClaims();
  if (!claims) return null;
  return findUserByAuthId(db, claims.sub);
}
