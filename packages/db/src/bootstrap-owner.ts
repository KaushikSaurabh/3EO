import type { Kysely } from "kysely";
import type { Database } from "./types.js";

export interface BootstrapOwnerInput {
  email: string;
  name?: string;
  orgName: string;
  brandName: string;
}

export interface BootstrapOwnerResult {
  organizationId: string;
  userId: string;
  tenantId: string;
  created: { organization: boolean; user: boolean; membership: boolean; brandLinked: boolean };
}

// Creates the FIRST owner so someone can sign in at all (sign-in is invitation-only and the
// invite flow does not exist yet). Idempotent: running it twice changes nothing. It refuses to
// silently move a brand between organizations or change an existing member's role.
export async function bootstrapOwner(db: Kysely<Database>, input: BootstrapOwnerInput): Promise<BootstrapOwnerResult> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`invalid email: ${input.email}`);

  return db.transaction().execute(async (trx) => {
    const brands = await trx.selectFrom("tenants").select(["id", "organization_id"]).where("name", "=", input.brandName).execute();
    if (brands.length !== 1) throw new Error(`expected exactly one brand named "${input.brandName}", found ${brands.length}`);
    const brand = brands[0]!;

    let orgId = brand.organization_id;
    let createdOrg = false;
    if (orgId) {
      const existing = await trx.selectFrom("organizations").select("name").where("id", "=", orgId).executeTakeFirstOrThrow();
      if (existing.name !== input.orgName) throw new Error(`brand "${input.brandName}" already belongs to "${existing.name}", not "${input.orgName}"`);
    } else {
      const byName = await trx.selectFrom("organizations").select("id").where("name", "=", input.orgName).execute();
      if (byName.length > 1) throw new Error(`more than one organization named "${input.orgName}"`);
      if (byName.length === 1) orgId = byName[0]!.id;
      else {
        orgId = (await trx.insertInto("organizations").values({ name: input.orgName }).returning("id").executeTakeFirstOrThrow()).id;
        createdOrg = true;
      }
      await trx.updateTable("tenants").set({ organization_id: orgId }).where("id", "=", brand.id).execute();
    }

    let user = await trx.selectFrom("users").select("id").where((eb) => eb(eb.fn("lower", ["email"]), "=", email)).executeTakeFirst();
    const createdUser = !user;
    if (!user) user = await trx.insertInto("users").values({ email, name: input.name ?? null }).returning("id").executeTakeFirstOrThrow();

    const member = await trx.selectFrom("organization_members").select(["id", "role"]).where("organization_id", "=", orgId!).where("user_id", "=", user.id).executeTakeFirst();
    if (member && member.role !== "owner") throw new Error(`${email} is already a ${member.role} of this organization; change the role deliberately, not through bootstrap`);
    if (!member) await trx.insertInto("organization_members").values({ organization_id: orgId!, user_id: user.id, role: "owner" }).execute();

    return {
      organizationId: orgId!,
      userId: user.id,
      tenantId: brand.id,
      created: { organization: createdOrg, user: createdUser, membership: !member, brandLinked: !brand.organization_id },
    };
  });
}
