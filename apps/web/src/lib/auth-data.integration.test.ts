import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { findUserByAuthId, linkAuthUser, listAccessibleBrands, userExistsByEmail } from "./auth-data";

// Real Postgres: these queries ARE the authorization boundary (the identity tables have no RLS).
describe("auth-data against real Postgres", () => {
  let t: TestDb;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    t = await startTestDb(25975);
    const db = t.db;
    const orgA = await db.insertInto("organizations").values({ name: "Org A" }).returning("id").executeTakeFirstOrThrow();
    const orgB = await db.insertInto("organizations").values({ name: "Org B" }).returning("id").executeTakeFirstOrThrow();
    const mkBrand = (name: string, organization_id: string | null) => db.insertInto("tenants").values({ name, organization_id }).returning("id").executeTakeFirstOrThrow();
    const a1 = await mkBrand("A1", orgA.id);
    const a2 = await mkBrand("A2", orgA.id);
    const b1 = await mkBrand("B1", orgB.id);
    const orphan = await mkBrand("Orphan", null);
    const mkUser = (email: string) => db.insertInto("users").values({ email }).returning("id").executeTakeFirstOrThrow();
    const [owner, admin, editor, viewer, ungranted, bOwner, noMembership] = await Promise.all(
      ["Owner@A.test", "admin@a.test", "editor@a.test", "viewer@a.test", "ungranted@a.test", "owner@b.test", "nobody@x.test"].map(mkUser));
    const mem = (org: string, user: string, role: "owner" | "admin" | "editor" | "viewer") =>
      db.insertInto("organization_members").values({ organization_id: org, user_id: user, role }).returning("id").executeTakeFirstOrThrow();
    await mem(orgA.id, owner.id, "owner");
    await mem(orgA.id, admin.id, "admin");
    const e = await mem(orgA.id, editor.id, "editor");
    const v = await mem(orgA.id, viewer.id, "viewer");
    await mem(orgA.id, ungranted.id, "viewer");
    await mem(orgB.id, bOwner.id, "owner");
    await db.insertInto("member_brand_access").values([
      { organization_member_id: e.id, tenant_id: a2.id },
      { organization_member_id: v.id, tenant_id: a1.id },
    ]).execute();
    Object.assign(id, { a1: a1.id, a2: a2.id, b1: b1.id, orphan: orphan.id, owner: owner.id, admin: admin.id, editor: editor.id, viewer: viewer.id, ungranted: ungranted.id, bOwner: bOwner.id, noMembership: noMembership.id });
  }, 180_000);

  afterAll(async () => { await t.teardown(); });

  const names = async (userId: string) => (await listAccessibleBrands(t.db, userId)).map((b) => `${b.name}:${b.role}`);

  it("owner and admin reach every brand of their own organization only", async () => {
    expect(await names(id.owner!)).toEqual(["A1:owner", "A2:owner"]);
    expect(await names(id.admin!)).toEqual(["A1:admin", "A2:admin"]);
    expect(await names(id.bOwner!)).toEqual(["B1:owner"]);
  });

  it("editor and viewer reach only brands they were granted", async () => {
    expect(await names(id.editor!)).toEqual(["A2:editor"]);
    expect(await names(id.viewer!)).toEqual(["A1:viewer"]);
    expect(await names(id.ungranted!)).toEqual([]);
  });

  it("a person with no membership, and a brand with no organization, are unreachable", async () => {
    expect(await names(id.noMembership!)).toEqual([]);
    const all = (await Promise.all(Object.values(id).map((u) => listAccessibleBrands(t.db, u).catch(() => [])))).flat();
    expect(all.map((b) => b.id)).not.toContain(id.orphan);
  });

  it("matches registered emails case-insensitively and rejects unknown ones", async () => {
    expect(await userExistsByEmail(t.db, " owner@a.TEST ")).toBe(true);
    expect(await userExistsByEmail(t.db, "stranger@a.test")).toBe(false);
  });

  it("binds a Supabase identity once, idempotently, and refuses a second identity for the same email", async () => {
    const first = await linkAuthUser(t.db, { sub: "sub-owner", email: "OWNER@a.test", emailConfirmed: true });
    expect(first?.id).toBe(id.owner);
    expect((await linkAuthUser(t.db, { sub: "sub-owner", email: "owner@a.test", emailConfirmed: true }))?.id).toBe(id.owner);
    expect(await linkAuthUser(t.db, { sub: "sub-attacker", email: "owner@a.test", emailConfirmed: true })).toBeNull();
    expect((await findUserByAuthId(t.db, "sub-owner"))?.id).toBe(id.owner);
    expect(await findUserByAuthId(t.db, "sub-attacker")).toBeNull();
  });

  it("does not sign in an unregistered email", async () => {
    expect(await linkAuthUser(t.db, { sub: "sub-x", email: "stranger@a.test", emailConfirmed: true })).toBeNull();
    expect(await findUserByAuthId(t.db, "sub-x")).toBeNull();
  });

  it("refuses to bind an identity whose email was never confirmed, and leaves the user unbound", async () => {
    expect(await linkAuthUser(t.db, { sub: "sub-unconfirmed", email: "admin@a.test", emailConfirmed: false })).toBeNull();
    expect(await findUserByAuthId(t.db, "sub-unconfirmed")).toBeNull();
    // still free to be claimed by the genuine, confirmed identity afterwards
    expect((await linkAuthUser(t.db, { sub: "sub-admin", email: "admin@a.test", emailConfirmed: true }))?.id).toBe(id.admin);
  });

  it("when two different identities race to bind the same unbound user, exactly one wins", async () => {
    const results = await Promise.all([
      linkAuthUser(t.db, { sub: "race-1", email: "editor@a.test", emailConfirmed: true }),
      linkAuthUser(t.db, { sub: "race-2", email: "editor@a.test", emailConfirmed: true }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results[0] ? "race-1" : "race-2";
    expect((await findUserByAuthId(t.db, winner))?.id).toBe(id.editor);
    expect(await findUserByAuthId(t.db, winner === "race-1" ? "race-2" : "race-1")).toBeNull();
  });
});
