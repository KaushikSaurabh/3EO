import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { canManageOrganization, type OrgRole } from "./auth-data";

// Adding people, changing roles and removing people. These tables have no row-level security, so every
// rule is enforced here: the organization comes from the brand the caller was authorized for, never from
// the form, and each member or brand id from the form is checked to belong to that organization.

export const PEOPLE_NOTICE = {
  added: { ok: true, text: "Added. They can sign in with that email address from the sign-in page." },
  updated: { ok: true, text: "Role updated." },
  removed: { ok: true, text: "Removed. They can no longer open this organization's brands." },
  forbidden: { ok: false, text: "Your role cannot manage people." },
  owner_only: { ok: false, text: "Only an owner can add, change or remove an owner." },
  self: { ok: false, text: "You cannot change or remove yourself. Ask another owner or admin." },
  invalid_email: { ok: false, text: "Enter a valid email address." },
  invalid_role: { ok: false, text: "Choose a role." },
  exists: { ok: false, text: "That person is already in this organization." },
  no_brand: { ok: false, text: "Editors and viewers need at least one brand." },
  not_found: { ok: false, text: "That person is no longer in this organization." },
  no_organization: { ok: false, text: "This brand is not in an organization yet." },
} as const;
export type PeopleResult = keyof typeof PEOPLE_NOTICE;
export const isPeopleResult = (v: unknown): v is PeopleResult => typeof v === "string" && Object.prototype.hasOwnProperty.call(PEOPLE_NOTICE, v);

const ROLES: OrgRole[] = ["owner", "admin", "editor", "viewer"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const needsBrands = (role: OrgRole) => role === "editor" || role === "viewer";

interface Actor { tenantId: string; userId: string; role: OrgRole }

// The caller's organization, and the brand ids in it that the form is allowed to name.
async function scope(db: Kysely<Database>, actor: Actor, role: unknown, brandIds: string[]): Promise<{ fail: PeopleResult } | { organizationId: string; granted: string[] }> {
  if (!canManageOrganization(actor.role)) return { fail: "forbidden" };
  const tenant = await db.selectFrom("tenants").select("organization_id").where("id", "=", actor.tenantId).executeTakeFirst();
  if (!tenant?.organization_id) return { fail: "no_organization" };
  if (role !== undefined && !ROLES.includes(role as OrgRole)) return { fail: "invalid_role" };
  if (role === "owner" && actor.role !== "owner") return { fail: "owner_only" };
  const brands = await db.selectFrom("tenants").select("id").where("organization_id", "=", tenant.organization_id).execute();
  const allowed = new Set(brands.map((b) => b.id));
  const granted = Array.from(new Set(brandIds)).filter((id) => allowed.has(id));
  if (role !== undefined && needsBrands(role as OrgRole) && granted.length === 0) return { fail: "no_brand" };
  return { organizationId: tenant.organization_id, granted };
}

// The member being changed must be in the caller's organization, must not be the caller, and an owner
// can only be touched by an owner.
async function target(db: Kysely<Database>, actor: Actor, organizationId: string, memberId: string): Promise<{ fail: PeopleResult } | { member: { id: string; user_id: string; role: OrgRole } }> {
  const member = await db.selectFrom("organization_members").select(["id", "user_id", "role"])
    .where("id", "=", memberId).where("organization_id", "=", organizationId).executeTakeFirst();
  if (!member) return { fail: "not_found" };
  if (member.user_id === actor.userId) return { fail: "self" };
  if (member.role === "owner" && actor.role !== "owner") return { fail: "owner_only" };
  return { member };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function addMember(db: Kysely<Database>, input: Actor & { email: string; name: string; newRole: string; brandIds: string[] }): Promise<PeopleResult> {
  const email = input.email.trim().toLowerCase().slice(0, 254);
  const s = await scope(db, input, input.newRole, input.brandIds.filter((id) => UUID.test(id)));
  if ("fail" in s) return s.fail;
  if (!EMAIL.test(email)) return "invalid_email";
  const role = input.newRole as OrgRole;
  const name = input.name.trim().slice(0, 120) || null;

  return db.transaction().execute(async (trx): Promise<PeopleResult> => {
    const existing = await trx.selectFrom("users").select("id").where((eb) => eb(eb.fn("lower", ["email"]), "=", email)).executeTakeFirst();
    const user = existing ?? await trx.insertInto("users").values({ email, name }).returning("id").executeTakeFirstOrThrow();
    const already = await trx.selectFrom("organization_members").select("id").where("organization_id", "=", s.organizationId).where("user_id", "=", user.id).executeTakeFirst();
    if (already) return "exists";
    const member = await trx.insertInto("organization_members").values({ organization_id: s.organizationId, user_id: user.id, role }).returning("id").executeTakeFirstOrThrow();
    if (needsBrands(role)) await trx.insertInto("member_brand_access").values(s.granted.map((tenant_id) => ({ organization_member_id: member.id, tenant_id }))).execute();
    return "added";
  });
}

export async function changeMember(db: Kysely<Database>, input: Actor & { memberId: string; newRole: string; brandIds: string[] }): Promise<PeopleResult> {
  const s = await scope(db, input, input.newRole, input.brandIds.filter((id) => UUID.test(id)));
  if ("fail" in s) return s.fail;
  if (!UUID.test(input.memberId)) return "not_found";
  const t = await target(db, input, s.organizationId, input.memberId);
  if ("fail" in t) return t.fail;
  const role = input.newRole as OrgRole;

  return db.transaction().execute(async (trx): Promise<PeopleResult> => {
    await trx.updateTable("organization_members").set({ role }).where("id", "=", t.member.id).execute();
    // Owners and admins reach every brand by role, so they hold no grants; editors and viewers hold exactly the chosen ones.
    await trx.deleteFrom("member_brand_access").where("organization_member_id", "=", t.member.id).execute();
    if (needsBrands(role)) await trx.insertInto("member_brand_access").values(s.granted.map((tenant_id) => ({ organization_member_id: t.member.id, tenant_id }))).execute();
    return "updated";
  });
}

export async function removeMember(db: Kysely<Database>, input: Actor & { memberId: string }): Promise<PeopleResult> {
  const s = await scope(db, input, undefined, []);
  if ("fail" in s) return s.fail;
  if (!UUID.test(input.memberId)) return "not_found";
  const t = await target(db, input, s.organizationId, input.memberId);
  if ("fail" in t) return t.fail;

  return db.transaction().execute(async (trx): Promise<PeopleResult> => {
    await trx.deleteFrom("member_brand_access").where("organization_member_id", "=", t.member.id).execute();
    await trx.deleteFrom("organization_members").where("id", "=", t.member.id).execute();
    // The person's own record stays: they may belong to another organization, and what they approved keeps their name.
    return "removed";
  });
}
