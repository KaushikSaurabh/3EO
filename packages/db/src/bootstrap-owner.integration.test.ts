import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "./test-db.js";
import { bootstrapOwner } from "./bootstrap-owner.js";

describe("bootstrapOwner against real Postgres", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await startTestDb(25976);
    await t.db.insertInto("tenants").values({ name: "Brand A" }).execute();
  }, 180_000);
  afterAll(async () => { await t.teardown(); });

  const input = { email: " Boss@Example.COM ", name: "Boss", orgName: "Org", brandName: "Brand A" };

  it("creates the organization, owner and link, then is a no-op the second time", async () => {
    const first = await bootstrapOwner(t.db, input);
    expect(first.created).toEqual({ organization: true, user: true, membership: true, brandLinked: true });
    const again = await bootstrapOwner(t.db, input);
    expect(again.created).toEqual({ organization: false, user: false, membership: false, brandLinked: false });
    expect(again.userId).toBe(first.userId);
    const rows = await t.db.selectFrom("organization_members").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.role).toBe("owner");
    expect((await t.db.selectFrom("users").select("email").execute())[0]!.email).toBe("boss@example.com");
  });

  it("refuses to move a brand to a different organization", async () => {
    await expect(bootstrapOwner(t.db, { ...input, orgName: "Other Org" })).rejects.toThrow(/already belongs to "Org"/);
  });

  it("refuses to change an existing member's role, and an unknown brand, and a bad email", async () => {
    const org = await t.db.selectFrom("organizations").select("id").executeTakeFirstOrThrow();
    const u = await t.db.insertInto("users").values({ email: "viewer@example.com" }).returning("id").executeTakeFirstOrThrow();
    await t.db.insertInto("organization_members").values({ organization_id: org.id, user_id: u.id, role: "viewer" }).execute();
    await expect(bootstrapOwner(t.db, { ...input, email: "viewer@example.com" })).rejects.toThrow(/already a viewer/);
    await expect(bootstrapOwner(t.db, { ...input, brandName: "Nope" })).rejects.toThrow(/exactly one brand/);
    await expect(bootstrapOwner(t.db, { ...input, email: "not-an-email" })).rejects.toThrow(/invalid email/);
  });
});
