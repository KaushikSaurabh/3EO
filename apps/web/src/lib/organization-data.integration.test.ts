import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { fetchOrganizationView } from "./organization-data";

// Real Postgres: the org tables have no RLS, so the query scoping IS the access boundary.
describe("fetchOrganizationView against real Postgres", () => {
  let t: TestDb;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await startTestDb(25974);
    const db = t.db;
    const orgA = await db.insertInto("organizations").values({ name: "Org A" }).returning("id").executeTakeFirstOrThrow();
    const orgB = await db.insertInto("organizations").values({ name: "Org B" }).returning("id").executeTakeFirstOrThrow();
    const brand1 = await db.insertInto("tenants").values({ name: "Brand One", organization_id: orgA.id }).returning("id").executeTakeFirstOrThrow();
    const brand2 = await db.insertInto("tenants").values({ name: "Brand Two", organization_id: orgA.id }).returning("id").executeTakeFirstOrThrow();
    const other = await db.insertInto("tenants").values({ name: "Other Org Brand", organization_id: orgB.id }).returning("id").executeTakeFirstOrThrow();
    const loner = await db.insertInto("tenants").values({ name: "No Org Brand" }).returning("id").executeTakeFirstOrThrow();
    const mk = (email: string, name: string | null) => db.insertInto("users").values({ email, name }).returning("id").executeTakeFirstOrThrow();
    const [owner, editor, viewer, stranger] = await Promise.all([mk("owner@a.test", "Olivia Owner"), mk("editor@a.test", null), mk("viewer@a.test", null), mk("stranger@b.test", null)]);
    const member = (org: string, user: string, role: "owner" | "admin" | "editor" | "viewer") =>
      db.insertInto("organization_members").values({ organization_id: org, user_id: user, role }).returning("id").executeTakeFirstOrThrow();
    await member(orgA.id, owner.id, "owner");
    const ed = await member(orgA.id, editor.id, "editor");
    await member(orgA.id, viewer.id, "viewer");
    await member(orgB.id, stranger.id, "owner");
    await db.insertInto("member_brand_access").values({ organization_member_id: ed.id, tenant_id: brand2.id }).execute();
    const future = new Date(Date.now() + 7 * 864e5), past = new Date(Date.now() - 864e5);
    const inv = (email: string, expires_at: Date, accepted_at: Date | null) =>
      db.insertInto("organization_invites").values({ organization_id: orgA.id, email, role: "viewer", invited_by: owner.id, token: `tok-${email}`, expires_at, accepted_at }).execute();
    await inv("pending@a.test", future, null);
    await inv("expired@a.test", past, null);
    await inv("accepted@a.test", future, new Date());
    Object.assign(ids, { brand1: brand1.id, other: other.id, loner: loner.id });
  }, 180_000);

  afterAll(async () => { await t.teardown(); });

  it("returns an empty view for a brand with no organization", async () => {
    const view = await fetchOrganizationView(t.db, ids.loner!);
    expect(view).toEqual({ organization: null, brands: [], members: [], invites: [] });
  });

  it("lists the organization's brands and members with role-derived brand access", async () => {
    const view = await fetchOrganizationView(t.db, ids.brand1!);
    expect(view.organization?.name).toBe("Org A");
    expect(view.brands.map((b) => b.name)).toEqual(["Brand One", "Brand Two"]);
    const by = Object.fromEntries(view.members.map((m) => [m.email, m]));
    expect(by["owner@a.test"]!.brandNames).toBe("all");
    expect(by["owner@a.test"]!.name).toBe("Olivia Owner");
    expect(by["editor@a.test"]!.brandNames).toEqual(["Brand Two"]);
    expect(by["viewer@a.test"]!.brandNames).toEqual([]);
  });

  it("never leaks another organization's people, brands or invites", async () => {
    const view = await fetchOrganizationView(t.db, ids.brand1!);
    expect(view.members.map((m) => m.email)).not.toContain("stranger@b.test");
    expect(view.brands.map((b) => b.name)).not.toContain("Other Org Brand");
    const other = await fetchOrganizationView(t.db, ids.other!);
    expect(other.members.map((m) => m.email)).toEqual(["stranger@b.test"]);
    expect(other.invites).toEqual([]);
  });

  it("shows unaccepted invites, flags expired ones, and hides accepted ones", async () => {
    const view = await fetchOrganizationView(t.db, ids.brand1!);
    const by = Object.fromEntries(view.invites.map((i) => [i.email, i]));
    expect(Object.keys(by).sort()).toEqual(["expired@a.test", "pending@a.test"]);
    expect(by["pending@a.test"]!.expired).toBe(false);
    expect(by["expired@a.test"]!.expired).toBe(true);
    expect(by["pending@a.test"]!.invitedBy).toBe("owner@a.test");
  });
});
