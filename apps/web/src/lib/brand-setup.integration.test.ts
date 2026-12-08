import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { withTenant } from "../../../../packages/db/src/client.js";
import { parseList } from "../../../../packages/db/src/property-lists.js";
import { buildSetupDraft, fetchSavedSetup, fetchSuggestion, saveBrandSetup, type SetupValue } from "./brand-setup";

// Real Postgres incl. row-level security: this writes the settings the runner then acts on.
describe("saveBrandSetup against real Postgres", () => {
  let t: TestDb;
  let tenantId: string;
  let otherId: string;

  const value: SetupValue = {
    brandNames: ["EduNews Today", "EduNews"],
    competitors: [{ name: "Inside Higher Ed", domain: "insidehighered.com" }, { name: "Smith, Jones and Co", domain: "https://www.sjc.com/x" }],
    prompts: ["summarize the visa rejections across the us, uk, canada, and australia.", "who covers UGC NET changes best?"],
    platforms: ["chatgpt", "claude", "grok"],
  };
  const props = (id: string) => withTenant(t.db, id, (trx) => trx.selectFrom("tenant_properties").select(["provider", "property_type", "property_id"]).where("tenant_id", "=", id).execute());
  const get = (rows: Awaited<ReturnType<typeof props>>, p: string, ty: string) => rows.find((r) => r.provider === p && r.property_type === ty)?.property_id;

  beforeAll(async () => {
    t = await startTestDb(25978);
    tenantId = (await t.db.insertInto("tenants").values({ name: "Setup Brand" }).returning("id").executeTakeFirstOrThrow()).id;
    otherId = (await t.db.insertInto("tenants").values({ name: "Other Brand" }).returning("id").executeTakeFirstOrThrow()).id;
  }, 180_000);
  afterAll(async () => { await t.teardown(); });

  it.each(["editor", "viewer"] as const)("refuses a %s and writes nothing", async (role) => {
    expect(await saveBrandSetup(t.db, { tenantId, role, value })).toEqual({ status: "forbidden" });
    expect(await props(tenantId)).toEqual([]);
  });

  it("refuses an invalid setup and leaves existing settings untouched", async () => {
    expect((await saveBrandSetup(t.db, { tenantId, role: "owner", value: { ...value, prompts: [] } })).status).toBe("invalid");
    expect(await props(tenantId)).toEqual([]);
  });

  it.each(["owner", "admin"] as const)("lets an %s save, in the format the runner reads", async (role) => {
    expect(await saveBrandSetup(t.db, { tenantId, role, value })).toEqual({ status: "saved" });
    const rows = await props(tenantId);
    // exactly what the runner's parseList sees: commas inside prompts and names survive
    expect(parseList(get(rows, "ai", "tracked_prompts")!)).toEqual(value.prompts);
    expect(parseList(get(rows, "brand", "name")!)).toEqual(["EduNews Today", "EduNews"]);
    expect(parseList(get(rows, "seo", "competitor_names")!)).toEqual(["Inside Higher Ed", "Smith, Jones and Co"]);
    expect(parseList(get(rows, "seo", "competitor_domains")!)).toEqual(["insidehighered.com", "sjc.com"]);
    expect(parseList(get(rows, "ai", "tracked_platforms")!)).toEqual(["chatgpt", "claude", "grok"]);
    expect(rows.every((r) => r.property_id.trim() !== "")).toBe(true);
  });

  it("replaces on re-save (no duplicate rows) and reads back through fetchSavedSetup", async () => {
    await saveBrandSetup(t.db, { tenantId, role: "owner", value: { ...value, platforms: ["perplexity"] } });
    const rows = await props(tenantId);
    expect(rows.filter((r) => r.provider === "ai" && r.property_type === "tracked_platforms")).toHaveLength(1);
    const saved = await fetchSavedSetup(t.db, tenantId);
    expect(saved.platforms).toEqual(["perplexity"]);
    expect(saved.prompts).toEqual(value.prompts);
    expect(saved.competitors).toEqual([{ name: "Inside Higher Ed", domain: "insidehighered.com" }, { name: "Smith, Jones and Co", domain: "sjc.com" }]);
  });

  it("an empty competitor list removes the old rows instead of storing an empty string", async () => {
    await saveBrandSetup(t.db, { tenantId, role: "owner", value: { ...value, competitors: [] } });
    const rows = await props(tenantId);
    expect(get(rows, "seo", "competitor_domains")).toBeUndefined();
    expect(get(rows, "seo", "competitor_names")).toBeUndefined();
  });

  it("saves trusted source sites as clean domains, reads them back, and removes the row when emptied", async () => {
    await saveBrandSetup(t.db, { tenantId, role: "owner", value: { ...value, trustedSources: ["https://www.UGCNET.nta.ac.in/x", "nta.ac.in", "nta.ac.in"] } });
    expect(get(await props(tenantId), "content", "trusted_sources")).toBe("ugcnet.nta.ac.in\nnta.ac.in");
    expect((await fetchSavedSetup(t.db, tenantId)).trustedSources).toEqual(["ugcnet.nta.ac.in", "nta.ac.in"]);
    await saveBrandSetup(t.db, { tenantId, role: "owner", value: { ...value, trustedSources: [] } });
    expect(get(await props(tenantId), "content", "trusted_sources")).toBeUndefined();
  });

  it("never touches another brand's settings", async () => {
    expect(await props(otherId)).toEqual([]);
  });

  it("reads the app's research from the setup-suggestion finding and builds a draft from it", async () => {
    const run = await withTenant(t.db, tenantId, (trx) => trx.insertInto("runs").values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron" }).returning("id").executeTakeFirstOrThrow());
    await t.db.insertInto("tasks").values({ task_id: "ai-citation-setup-suggestion", tracker_id: "TSK-TEST-SUG", tier: "B", pillar: "GEO" }).onConflict((oc) => oc.column("task_id").doNothing()).execute();
    await withTenant(t.db, tenantId, (trx) => trx.insertInto("findings").values({
      tenant_id: tenantId, task_id: "ai-citation-setup-suggestion", run_id: run.id, finding_type: "ai_citation_setup_suggestion", severity: "info",
      detail: JSON.stringify({ aliases: ["EduNews"], competitors: [{ name: "EdSurge", domains: ["edsurge.com"] }, { bogus: true }], suggestedPrompts: [{ prompt: "how do I pick a university abroad?" }, 42] }),
      first_seen_at: new Date(), last_seen_at: new Date(),
    }).execute());
    const suggestion = await fetchSuggestion(t.db, tenantId);
    expect(suggestion).toEqual({ aliases: ["EduNews"], competitors: [{ name: "EdSurge", domains: ["edsurge.com"] }], prompts: ["how do I pick a university abroad?"] });
    const draft = buildSetupDraft(await fetchSavedSetup(t.db, tenantId), suggestion);
    expect(draft.competitors.map((c) => c.domain)).toContain("edsurge.com");
    expect(await fetchSuggestion(t.db, otherId)).toBeNull();
  });
});
