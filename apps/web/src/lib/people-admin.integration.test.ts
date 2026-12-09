import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { addMember, changeMember, removeMember } from "./people-admin";
import { listAccessibleBrands, userExistsByEmail } from "./auth-data";
import { createBrand, deleteBrand, saveConnections, setPaused, startChecks } from "./brand-admin";
import { DEFAULT_TASKS } from "../../../../packages/db/src/default-tasks.js";
import { withTenant } from "../../../../packages/db/src/client.js";

// Real Postgres: the people tables have no row-level security, so these rules ARE the access boundary.
describe("adding, changing and removing people against real Postgres", () => {
  let t: TestDb;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    t = await startTestDb(25986);
    const db = t.db;
    const org = async (name: string) => (await db.insertInto("organizations").values({ name }).returning("id").executeTakeFirstOrThrow()).id;
    const brand = async (name: string, organization_id: string) => (await db.insertInto("tenants").values({ name, organization_id }).returning("id").executeTakeFirstOrThrow()).id;
    const user = async (email: string) => (await db.insertInto("users").values({ email, name: null }).returning("id").executeTakeFirstOrThrow()).id;
    const member = async (organization_id: string, user_id: string, role: "owner" | "admin" | "editor" | "viewer") =>
      (await db.insertInto("organization_members").values({ organization_id, user_id, role }).returning("id").executeTakeFirstOrThrow()).id;
    id.orgA = await org("Org A"); id.orgB = await org("Org B");
    id.brand1 = await brand("Brand One", id.orgA); id.brand2 = await brand("Brand Two", id.orgA); id.other = await brand("Other Org Brand", id.orgB);
    id.owner = await user("owner@a.test"); id.admin = await user("admin@a.test"); id.editor = await user("editor@a.test"); id.stranger = await user("owner@b.test");
    id.ownerM = await member(id.orgA, id.owner, "owner"); id.adminM = await member(id.orgA, id.admin, "admin");
    id.editorM = await member(id.orgA, id.editor, "editor"); id.strangerM = await member(id.orgB, id.stranger, "owner");
    await db.insertInto("member_brand_access").values({ organization_member_id: id.editorM, tenant_id: id.brand1 }).execute();
  }, 120_000);
  afterAll(async () => { await t?.teardown(); });

  const as = (who: "owner" | "admin" | "editor") => ({ tenantId: id.brand1!, userId: id[who]!, role: who });
  const roleOf = async (memberId: string) => (await t.db.selectFrom("organization_members").select("role").where("id", "=", memberId).executeTakeFirst())?.role ?? null;
  const brandsOf = async (email: string) => {
    const u = await t.db.selectFrom("users").select("id").where("email", "=", email).executeTakeFirstOrThrow();
    return (await listAccessibleBrands(t.db, u.id)).map((b) => b.name).sort();
  };

  it("an editor cannot add, change or remove anyone", async () => {
    expect(await addMember(t.db, { ...as("editor"), email: "x@a.test", name: "", newRole: "viewer", brandIds: [id.brand1!] })).toBe("forbidden");
    expect(await changeMember(t.db, { ...as("editor"), memberId: id.adminM!, newRole: "viewer", brandIds: [id.brand1!] })).toBe("forbidden");
    expect(await removeMember(t.db, { ...as("editor"), memberId: id.adminM! })).toBe("forbidden");
    expect(await userExistsByEmail(t.db, "x@a.test")).toBe(false);
    expect(await roleOf(id.adminM!)).toBe("admin");
  });

  it("adds a viewer who can then sign in and reach only the brands ticked", async () => {
    expect(await addMember(t.db, { ...as("admin"), email: "  New.Person@A.test ", name: "New Person", newRole: "viewer", brandIds: [id.brand2!] })).toBe("added");
    expect(await userExistsByEmail(t.db, "new.person@a.test")).toBe(true);
    expect(await brandsOf("new.person@a.test")).toEqual(["Brand Two"]);
    // Adding the same address again, in any letter case, does not create a second membership.
    expect(await addMember(t.db, { ...as("admin"), email: "NEW.PERSON@a.test", name: "", newRole: "editor", brandIds: [id.brand1!] })).toBe("exists");
    expect(await brandsOf("new.person@a.test")).toEqual(["Brand Two"]);
  });

  it("refuses a bad address, an unknown role, and an editor or viewer with no brand", async () => {
    expect(await addMember(t.db, { ...as("owner"), email: "not-an-email", name: "", newRole: "viewer", brandIds: [id.brand1!] })).toBe("invalid_email");
    expect(await addMember(t.db, { ...as("owner"), email: "y@a.test", name: "", newRole: "superuser", brandIds: [id.brand1!] })).toBe("invalid_role");
    expect(await addMember(t.db, { ...as("owner"), email: "y@a.test", name: "", newRole: "editor", brandIds: [] })).toBe("no_brand");
    expect(await userExistsByEmail(t.db, "y@a.test")).toBe(false);
  });

  it("never grants a brand from another organization, even when the form names it", async () => {
    // The only brand named belongs to Org B, so nothing valid is left and the person is not added.
    expect(await addMember(t.db, { ...as("owner"), email: "z@a.test", name: "", newRole: "viewer", brandIds: [id.other!] })).toBe("no_brand");
    expect(await addMember(t.db, { ...as("owner"), email: "z@a.test", name: "", newRole: "viewer", brandIds: [id.other!, id.brand1!] })).toBe("added");
    expect(await brandsOf("z@a.test")).toEqual(["Brand One"]);
  });

  it("only an owner can create or touch an owner", async () => {
    expect(await addMember(t.db, { ...as("admin"), email: "boss@a.test", name: "", newRole: "owner", brandIds: [] })).toBe("owner_only");
    expect(await changeMember(t.db, { ...as("admin"), memberId: id.editorM!, newRole: "owner", brandIds: [] })).toBe("owner_only");
    expect(await changeMember(t.db, { ...as("admin"), memberId: id.ownerM!, newRole: "viewer", brandIds: [id.brand1!] })).toBe("owner_only");
    expect(await removeMember(t.db, { ...as("admin"), memberId: id.ownerM! })).toBe("owner_only");
    expect(await roleOf(id.ownerM!)).toBe("owner");
    expect(await roleOf(id.editorM!)).toBe("editor");
  });

  it("nobody can change or remove themselves, so the last owner cannot be lost", async () => {
    expect(await changeMember(t.db, { ...as("owner"), memberId: id.ownerM!, newRole: "viewer", brandIds: [id.brand1!] })).toBe("self");
    expect(await removeMember(t.db, { ...as("owner"), memberId: id.ownerM! })).toBe("self");
    expect(await removeMember(t.db, { ...as("admin"), memberId: id.adminM! })).toBe("self");
    expect(await roleOf(id.ownerM!)).toBe("owner");
  });

  it("cannot reach a member of another organization", async () => {
    expect(await changeMember(t.db, { ...as("owner"), memberId: id.strangerM!, newRole: "viewer", brandIds: [id.brand1!] })).toBe("not_found");
    expect(await removeMember(t.db, { ...as("owner"), memberId: id.strangerM! })).toBe("not_found");
    expect(await removeMember(t.db, { ...as("owner"), memberId: "'; drop table users; --" })).toBe("not_found");
    expect(await roleOf(id.strangerM!)).toBe("owner");
  });

  it("changing a role replaces the brands, and promoting to admin opens every brand", async () => {
    expect(await changeMember(t.db, { ...as("admin"), memberId: id.editorM!, newRole: "viewer", brandIds: [id.brand2!] })).toBe("updated");
    expect(await brandsOf("editor@a.test")).toEqual(["Brand Two"]);
    expect(await changeMember(t.db, { ...as("owner"), memberId: id.editorM!, newRole: "admin", brandIds: [] })).toBe("updated");
    expect(await brandsOf("editor@a.test")).toEqual(["Brand One", "Brand Two"]);
    const grants = await t.db.selectFrom("member_brand_access").select("id").where("organization_member_id", "=", id.editorM!).execute();
    expect(grants).toHaveLength(0);
  });

  it("removing a person closes every brand to them and keeps their own record", async () => {
    expect(await removeMember(t.db, { ...as("owner"), memberId: id.editorM! })).toBe("removed");
    expect(await brandsOf("editor@a.test")).toEqual([]);
    expect(await userExistsByEmail(t.db, "editor@a.test")).toBe(true);
    expect(await removeMember(t.db, { ...as("owner"), memberId: id.editorM! })).toBe("not_found");
  });

  it("an owner or admin creates a brand in their own organization, with nothing scheduled", async () => {
    expect((await createBrand(t.db, { tenantId: id.brand1!, role: "editor", name: "Sneaky", site: "example.com" })).result).toBe("forbidden");
    expect((await createBrand(t.db, { tenantId: id.brand1!, role: "admin", name: " ", site: "example.com" })).result).toBe("invalid_name");
    expect((await createBrand(t.db, { tenantId: id.brand1!, role: "admin", name: "Fresh", site: "localhost" })).result).toBe("invalid_site");
    expect((await createBrand(t.db, { tenantId: id.brand1!, role: "admin", name: "brand one", site: "example.com" })).result).toBe("exists");
    const made = await createBrand(t.db, { tenantId: id.brand1!, role: "admin", name: "  Fresh   Brand ", site: "Example.com/path" });
    expect(made.result).toBe("created");
    const row = await t.db.selectFrom("tenants").select(["name", "organization_id"]).where("id", "=", made.id!).executeTakeFirstOrThrow();
    expect(row).toEqual({ name: "Fresh Brand", organization_id: id.orgA });
    // The owner of the organization can open it; the owner of another organization cannot.
    expect((await listAccessibleBrands(t.db, id.owner!)).map((b) => b.name)).toContain("Fresh Brand");
    expect((await listAccessibleBrands(t.db, id.stranger!)).map((b) => b.name)).not.toContain("Fresh Brand");
    // Nothing runs for a new brand until its checks are started.
    expect(await t.db.selectFrom("tenant_task_schedules").select("id").where("tenant_id", "=", made.id!).execute()).toHaveLength(0);
  });

  it("connects a new brand, starts its checks once, and pauses and resumes it", async () => {
    const made = await createBrand(t.db, { tenantId: id.brand1!, role: "owner", name: "Connected Brand", site: "connected.example" });
    const brand = made.id!;
    const props = async () => Object.fromEntries((await withTenant(t.db, brand, (trx) => trx.selectFrom("tenant_properties").select(["provider", "property_type", "property_id"]).where("tenant_id", "=", brand).execute())).map((p) => [`${p.provider}/${p.property_type}`, p.property_id]));
    const schedules = () => t.db.selectFrom("tenant_task_schedules").select(["task_id", "cadence"]).where("tenant_id", "=", brand).execute();

    // An editor can do none of it.
    expect(await saveConnections(t.db, { tenantId: brand, role: "editor", site: "x.example", sitemap: "", searchConsole: "", ga4: "" })).toBe("forbidden");
    expect(await startChecks(t.db, { tenantId: brand, role: "editor" })).toBe("forbidden");
    expect(await setPaused(t.db, { tenantId: brand, role: "viewer", paused: true })).toBe("forbidden");

    // A bad value is refused and nothing already saved is touched.
    expect(await saveConnections(t.db, { tenantId: brand, role: "admin", site: "connected.example", sitemap: "", searchConsole: "connected.example", ga4: "" })).toBe("invalid_search_console");
    expect(await saveConnections(t.db, { tenantId: brand, role: "admin", site: "connected.example", sitemap: "", searchConsole: "", ga4: "G-XYZ" })).toBe("invalid_ga4");
    expect(await props()).toEqual({ "site/base_url": "https://connected.example" });

    expect(await saveConnections(t.db, { tenantId: brand, role: "admin", site: "www.connected.example", sitemap: "https://www.connected.example/sitemap.xml", searchConsole: "sc-domain:connected.example", ga4: "123456789" })).toBe("connections_saved");
    expect(await props()).toEqual({ "site/base_url": "https://www.connected.example", "site/sitemap_url": "https://www.connected.example/sitemap.xml", "gsc/site_url": "sc-domain:connected.example", "ga4/property_id": "properties/123456789" });
    // Saving again replaces each value instead of adding a second one, and an emptied field clears it.
    expect(await saveConnections(t.db, { tenantId: brand, role: "admin", site: "www.connected.example", sitemap: "", searchConsole: "sc-domain:connected.example", ga4: "987654321" })).toBe("connections_saved");
    expect(await props()).toEqual({ "site/base_url": "https://www.connected.example", "gsc/site_url": "sc-domain:connected.example", "ga4/property_id": "properties/987654321" });

    // Starting schedules exactly the standard checks the catalogue knows, once.
    const known = DEFAULT_TASKS.slice(0, 3);
    await t.db.insertInto("tasks").values(known.map(({ task_id, tracker_id, tier, pillar }) => ({ task_id, tracker_id: `T-${tracker_id}`, tier, pillar }))).onConflict((oc) => oc.column("task_id").doNothing()).execute();
    expect(await startChecks(t.db, { tenantId: brand, role: "owner" })).toBe("started");
    const started = await schedules();
    expect(started.map((r) => r.task_id).sort()).toEqual((await t.db.selectFrom("tasks").select("task_id").where("task_id", "in", DEFAULT_TASKS.map((x) => x.task_id)).execute()).map((r) => r.task_id).sort());
    expect(started.length).toBeGreaterThanOrEqual(3);
    expect(await startChecks(t.db, { tenantId: brand, role: "owner" })).toBe("already_started");
    expect(await schedules()).toHaveLength(started.length);
    // Another brand in the same organization is untouched.
    expect(await t.db.selectFrom("tenant_task_schedules").select("id").where("tenant_id", "=", id.brand2!).execute()).toHaveLength(0);

    const pausedAt = async () => (await t.db.selectFrom("tenants").select("suspend_at").where("id", "=", brand).executeTakeFirstOrThrow()).suspend_at;
    expect(await setPaused(t.db, { tenantId: brand, role: "admin", paused: true })).toBe("paused");
    expect((await pausedAt())!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await setPaused(t.db, { tenantId: brand, role: "admin", paused: false })).toBe("resumed");
    expect(await pausedAt()).toBeNull();
    // Pausing keeps the schedules and the settings.
    expect(await schedules()).toHaveLength(started.length);
  });

  it("will not start checks for a brand with no website address", async () => {
    const bare = (await t.db.insertInto("tenants").values({ name: "Bare Brand", organization_id: id.orgA! }).returning("id").executeTakeFirstOrThrow()).id;
    expect(await startChecks(t.db, { tenantId: bare, role: "owner" })).toBe("no_site");
    expect(await t.db.selectFrom("tenant_task_schedules").select("id").where("tenant_id", "=", bare).execute()).toHaveLength(0);
  });

  it("only an owner deletes a brand, only in their organization, never the one being viewed, never one with history", async () => {
    const exists = async (brandId: string) => !!(await t.db.selectFrom("tenants").select("id").where("id", "=", brandId).executeTakeFirst());
    const made = await createBrand(t.db, { tenantId: id.brand1!, role: "owner", name: "Mistake Brand", site: "mistake.example" });
    const mistake = made.id!;
    await startChecks(t.db, { tenantId: mistake, role: "owner" });
    await setPaused(t.db, { tenantId: mistake, role: "owner", paused: true });

    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "admin", brandId: mistake })).toBe("owner_only");
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: id.brand1! })).toBe("current");
    // A brand of another organization cannot be named, and neither can something that is not an id.
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: id.other! })).toBe("not_found");
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: "'; drop table tenants; --" })).toBe("not_found");
    expect(await exists(mistake)).toBe(true);
    expect(await exists(id.other!)).toBe(true);

    // One run is enough history to refuse, and nothing of the brand is removed.
    const ran = (await createBrand(t.db, { tenantId: id.brand1!, role: "owner", name: "Ran Once", site: "ran.example" })).id!;
    await withTenant(t.db, ran, (trx) => trx.insertInto("runs").values({ tenant_id: ran, cadence: "daily", trigger_source: "cron", status: "succeeded", finished_at: new Date() }).execute());
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: ran })).toBe("has_history");
    expect(await exists(ran)).toBe(true);
    expect(await withTenant(t.db, ran, (trx) => trx.selectFrom("tenant_properties").select("id").where("tenant_id", "=", ran).execute())).toHaveLength(1);

    // The mistaken brand goes, with its schedules and settings, and nothing else does.
    const brandsBefore = (await t.db.selectFrom("tenants").select("id").execute()).length;
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: mistake })).toBe("deleted");
    expect(await exists(mistake)).toBe(false);
    expect((await t.db.selectFrom("tenants").select("id").execute()).length).toBe(brandsBefore - 1);
    expect(await t.db.selectFrom("tenant_task_schedules").select("id").where("tenant_id", "=", mistake).execute()).toHaveLength(0);
    expect(await withTenant(t.db, mistake, (trx) => trx.selectFrom("tenant_properties").select("id").where("tenant_id", "=", mistake).execute())).toHaveLength(0);
    expect((await listAccessibleBrands(t.db, id.owner!)).map((b) => b.name)).not.toContain("Mistake Brand");
    expect(await deleteBrand(t.db, { tenantId: id.brand1!, role: "owner", brandId: mistake })).toBe("not_found");
  });
});
