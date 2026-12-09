import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";

export type OrgRole = "owner" | "admin" | "editor" | "viewer";

export interface OrganizationView {
  organization: { id: string; name: string; createdAt: Date } | null;
  brands: Array<{ id: string; name: string }>;
  members: Array<{ id: string; userId: string; email: string; name: string | null; role: OrgRole; brandNames: string[] | "all"; brandIds: string[] }>;
  invites: Array<{ id: string; email: string; role: OrgRole; invitedBy: string; expiresAt: Date; expired: boolean }>;
}

// Read-only organization / membership snapshot for the brand being viewed.
// The organization is resolved ONLY from that brand's organization_id, never from
// a URL or client value, so one organization's people can't be reached through
// another's page. These tables have no RLS (identity tables), so this server-side
// resolution is the access boundary. The caller checks the viewer's role before calling this.
export async function fetchOrganizationView(db: Kysely<Database>, tenantId: string): Promise<OrganizationView> {
  const tenant = await db.selectFrom("tenants").select("organization_id").where("id", "=", tenantId).executeTakeFirst();
  if (!tenant?.organization_id) return { organization: null, brands: [], members: [], invites: [] };
  const orgId = tenant.organization_id;

  const organization = await db.selectFrom("organizations").select(["id", "name", "created_at"]).where("id", "=", orgId).executeTakeFirstOrThrow();
  const brands = await db.selectFrom("tenants").select(["id", "name"]).where("organization_id", "=", orgId).orderBy("name").execute();

  const members = await db
    .selectFrom("organization_members as m")
    .innerJoin("users as u", "u.id", "m.user_id")
    .select(["m.id", "m.user_id", "u.email", "u.name", "m.role"])
    .where("m.organization_id", "=", orgId)
    .orderBy("u.email")
    .execute();

  // Owner/admin reach every brand by role alone (no grant rows); editor/viewer only the granted ones.
  const grants = members.length
    ? await db
        .selectFrom("member_brand_access as g")
        .innerJoin("tenants as t", "t.id", "g.tenant_id")
        .select(["g.organization_member_id", "g.tenant_id", "t.name"])
        .where("g.organization_member_id", "in", members.map((m) => m.id))
        .execute()
    : [];

  const invites = await db
    .selectFrom("organization_invites as i")
    .innerJoin("users as u", "u.id", "i.invited_by")
    .select(["i.id", "i.email", "i.role", "u.email as invitedBy", "i.expires_at"])
    .where("i.organization_id", "=", orgId)
    .where("i.accepted_at", "is", null)
    .orderBy("i.expires_at")
    .execute();

  const now = Date.now();
  return {
    organization: { id: organization.id, name: organization.name, createdAt: organization.created_at },
    brands,
    members: members.map((m) => ({
      id: m.id,
      userId: m.user_id,
      brandIds: grants.filter((g) => g.organization_member_id === m.id).map((g) => g.tenant_id),
      email: m.email,
      name: m.name,
      role: m.role,
      brandNames: m.role === "owner" || m.role === "admin" ? "all" : grants.filter((g) => g.organization_member_id === m.id).map((g) => g.name).sort(),
    })),
    invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, invitedBy: i.invitedBy, expiresAt: i.expires_at, expired: new Date(i.expires_at).getTime() < now })),
  };
}

export const ROLE_ACCESS: Array<{ role: OrgRole; reach: string; can: string }> = [
  { role: "owner", reach: "All organization brands", can: "Everything, including organization settings and people." },
  { role: "admin", reach: "All organization brands", can: "Brand settings, sources, paid research, organization settings and people." },
  { role: "editor", reach: "Assigned brands", can: "Read reports, issues and figures; review and approve drafts; request articles." },
  { role: "viewer", reach: "Assigned brands", can: "Read reports, issues and figures; export." },
];
