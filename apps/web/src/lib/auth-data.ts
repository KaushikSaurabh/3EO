import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";

export type OrgRole = "owner" | "admin" | "editor" | "viewer";

export interface AppUser {
  id: string;
  email: string;
  name: string | null;
}

export interface AccessibleBrand {
  id: string;
  name: string;
  role: OrgRole;
}

const PROVIDER = "supabase";
const normalize = (email: string) => email.trim().toLowerCase();

// Sign-in is invitation-only: a person can only get in if a `users` row already exists for
// their email (created by an owner/admin or the bootstrap script). Supabase proves WHO they
// are; these tables decide WHAT they can reach.
export async function userExistsByEmail(db: Kysely<Database>, email: string): Promise<boolean> {
  const row = await db.selectFrom("users").select("id").where((eb) => eb(eb.fn("lower", ["email"]), "=", normalize(email))).executeTakeFirst();
  return !!row;
}

// First sign-in: bind the Supabase identity (sub) to the registered user. Refuses to rebind a user
// already bound to a DIFFERENT identity, so a second account claiming the same email cannot take over.
export async function linkAuthUser(db: Kysely<Database>, claims: { sub: string; email: string; emailConfirmed: boolean }): Promise<AppUser | null> {
  // Binding an identity to a registered user is only safe if the identity PROVED it controls
  // that email. `emailConfirmed` must come from the auth server (getUser().email_confirmed_at),
  // never from token claims the client can influence.
  if (!claims.emailConfirmed) return null;
  const user = await db
    .selectFrom("users")
    .select(["id", "email", "name", "auth_provider", "external_id"])
    .where((eb) => eb(eb.fn("lower", ["email"]), "=", normalize(claims.email)))
    .executeTakeFirst();
  if (!user) return null;
  const alreadyMine = (u: { auth_provider: string | null; external_id: string | null }) => u.external_id === claims.sub && u.auth_provider === PROVIDER;
  if (user.external_id) return alreadyMine(user) ? { id: user.id, email: user.email, name: user.name } : null;

  // Atomic: bind only while still unbound, so two first sign-ins racing cannot both win.
  const bound = await db
    .updateTable("users")
    .set({ auth_provider: PROVIDER, external_id: claims.sub })
    .where("id", "=", user.id)
    .where("external_id", "is", null)
    .returning("id")
    .executeTakeFirst();
  if (!bound) {
    const now = await db.selectFrom("users").select(["auth_provider", "external_id"]).where("id", "=", user.id).executeTakeFirst();
    if (!now || !alreadyMine(now)) return null;
  }
  return { id: user.id, email: user.email, name: user.name };
}

export async function findUserByAuthId(db: Kysely<Database>, sub: string): Promise<AppUser | null> {
  const user = await db
    .selectFrom("users")
    .select(["id", "email", "name"])
    .where("auth_provider", "=", PROVIDER)
    .where("external_id", "=", sub)
    .executeTakeFirst();
  return user ?? null;
}

// The ONLY definition of "which brands may this person open". Owner/admin reach every brand of
// their organization by role; editor/viewer only brands explicitly granted. A brand with no
// organization is reachable by nobody. Oldest brand first, so the default is stable.
export async function listAccessibleBrands(db: Kysely<Database>, userId: string): Promise<AccessibleBrand[]> {
  const rows = await db
    .selectFrom("tenants as t")
    .innerJoin("organization_members as m", (join) => join.onRef("m.organization_id", "=", "t.organization_id").on("m.user_id", "=", userId))
    .leftJoin("member_brand_access as g", (join) => join.onRef("g.organization_member_id", "=", "m.id").onRef("g.tenant_id", "=", "t.id"))
    .select(["t.id", "t.name", "m.role"])
    .where((eb) => eb.or([eb("m.role", "in", ["owner", "admin"]), eb("g.id", "is not", null)]))
    .orderBy("t.created_at", "asc")
    .orderBy("t.id", "asc")
    .execute();
  return rows;
}

export const canManageOrganization = (role: OrgRole) => role === "owner" || role === "admin";
