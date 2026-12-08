import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { withTenant } from "../../../../packages/db/src/client.js";
import { decideSourceSuggestion, fetchSourceSuggestions } from "./source-suggestions";

describe("source suggestions against real Postgres", () => {
  let t: TestDb;
  let id: string;
  let other: string;
  const suggest = (tenant: string, domains: string[]) => withTenant(t.db, tenant, async (trx) => {
    await trx.updateTable("findings").set({ resolved_at: new Date() }).where("task_id", "=", "trusted-source-discovery").execute();
    const run = await trx.insertInto("runs").values({ tenant_id: tenant, cadence: "monthly", trigger_source: "cron" }).returning("id").executeTakeFirstOrThrow();
    await trx.insertInto("findings").values({ tenant_id: tenant, run_id: run.id, task_id: "trusted-source-discovery", finding_type: "trusted_source_suggestion", severity: "info", entity_url: null,
      detail: JSON.stringify({ suggested: domains.map((d) => ({ domain: d, official: d.endsWith(".in") })), unverified: 0 }), first_seen_at: new Date(), last_seen_at: new Date() } as never).execute();
  });
  const prop = (tenant: string, type: string) => withTenant(t.db, tenant, (trx) => trx.selectFrom("tenant_properties").select("property_id").where("provider", "=", "content").where("property_type", "=", type).executeTakeFirst());

  beforeAll(async () => {
    t = await startTestDb(25985);
    await t.db.insertInto("tasks").values({ task_id: "trusted-source-discovery", tracker_id: "TSK-TEST-TSD", tier: "B", pillar: "SEO" }).onConflict((oc) => oc.column("task_id").doNothing()).execute();
    id = (await t.db.insertInto("tenants").values({ name: "Src Brand" }).returning("id").executeTakeFirstOrThrow()).id;
    other = (await t.db.insertInto("tenants").values({ name: "Other Brand" }).returning("id").executeTakeFirstOrThrow()).id;
  }, 180_000);
  afterAll(async () => { await t.teardown(); });

  it("lists open proposals and nothing for a brand with none", async () => {
    await suggest(id, ["nta.ac.in", "ugc.gov.in", "bigblog.com"]);
    expect((await fetchSourceSuggestions(t.db, id)).map((s) => s.domain)).toEqual(["nta.ac.in", "ugc.gov.in", "bigblog.com"]);
    expect(await fetchSourceSuggestions(t.db, other)).toEqual([]);
  });

  it("yes adds the site to the trusted list and removes it from the proposals; no remembers the refusal", async () => {
    expect(await decideSourceSuggestion(t.db, { tenantId: id, role: "owner", domain: "nta.ac.in", decision: "yes" })).toBe("yes");
    expect((await prop(id, "trusted_sources"))!.property_id).toBe("nta.ac.in");
    expect(await decideSourceSuggestion(t.db, { tenantId: id, role: "admin", domain: "bigblog.com", decision: "no" })).toBe("no");
    expect((await prop(id, "rejected_sources"))!.property_id).toBe("bigblog.com");
    expect((await fetchSourceSuggestions(t.db, id)).map((s) => s.domain)).toEqual(["ugc.gov.in"]);
    await decideSourceSuggestion(t.db, { tenantId: id, role: "owner", domain: "ugc.gov.in", decision: "yes" });
    expect((await prop(id, "trusted_sources"))!.property_id).toBe("nta.ac.in\nugc.gov.in");
  });

  it("editors and viewers cannot decide, and a domain that was never proposed is refused", async () => {
    await suggest(id, ["meity.gov.in"]);
    for (const role of ["editor", "viewer"] as const) expect(await decideSourceSuggestion(t.db, { tenantId: id, role, domain: "meity.gov.in", decision: "yes" })).toBe("forbidden");
    expect(await decideSourceSuggestion(t.db, { tenantId: id, role: "owner", domain: "evil.example", decision: "yes" })).toBe("unknown");
    expect((await prop(id, "trusted_sources"))!.property_id).not.toContain("evil.example");
  });

  it("refuses a sixth trusted site, and never touches another brand", async () => {
    await withTenant(t.db, id, async (trx) => {
      await trx.deleteFrom("tenant_properties").where("provider", "=", "content").where("property_type", "=", "trusted_sources").execute();
      await trx.insertInto("tenant_properties").values({ tenant_id: id, provider: "content", property_type: "trusted_sources", property_id: "a.gov\nb.gov\nc.gov\nd.gov\ne.gov", verified_at: null } as never).execute();
    });
    expect(await decideSourceSuggestion(t.db, { tenantId: id, role: "owner", domain: "meity.gov.in", decision: "yes" })).toBe("limit");
    expect(await prop(other, "trusted_sources")).toBeUndefined();
  });
});
