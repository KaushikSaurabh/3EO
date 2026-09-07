import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "./test-db.js";
import { runSeed } from "./seed.js";
import { createDb, withTenant } from "./client.js";

describe("seed database", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25956);
  }, 180_000);

  afterAll(async () => {
    if (testDb) {
      await testDb.teardown();
    }
  });

  it("should insert demo tenant, properties, and task schedules idempotently", async () => {
    const connectionString = `postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`;
    const demoSiteUrl = "https://example.com/demo";

    // 1st run
    await runSeed(connectionString, demoSiteUrl);

    let db = createDb(connectionString);

    const tenants1 = await db.selectFrom("tenants").selectAll().execute();
    expect(tenants1).toHaveLength(1);
    expect(tenants1[0].name).toBe("Demo Tenant");

    const tenantId = tenants1[0].id;

    await withTenant(db, tenantId, async (trx) => {
      const properties = await trx.selectFrom("tenant_properties").selectAll().execute();
      expect(properties).toHaveLength(3);
      expect(properties.find((p) => p.provider === "gsc" && p.property_type === "site_url")?.property_id).toBe(demoSiteUrl);
      expect(properties.find((p) => p.provider === "ga4" && p.property_type === "property_id")?.property_id).toBe("demo_ga4_property");
      // demoBaseUrl defaults to demoSiteUrl when not explicitly overridden -
      // correct whenever demoSiteUrl is already a real URL.
      expect(properties.find((p) => p.provider === "site" && p.property_type === "base_url")?.property_id).toBe(demoSiteUrl);

      const schedules = await trx.selectFrom("tenant_task_schedules").selectAll().execute();
      expect(schedules).toHaveLength(12);
    });

    await db.destroy();

    // 2nd run (idempotent check)
    await runSeed(connectionString, demoSiteUrl);

    db = createDb(connectionString);

    const tenants2 = await db.selectFrom("tenants").selectAll().execute();
    expect(tenants2).toHaveLength(1);

    await withTenant(db, tenantId, async (trx) => {
      const properties2 = await trx.selectFrom("tenant_properties").selectAll().execute();
      expect(properties2).toHaveLength(3);

      const schedules2 = await trx.selectFrom("tenant_task_schedules").selectAll().execute();
      expect(schedules2).toHaveLength(12);
    });

    await db.destroy();

    // 3rd run with a DIFFERENT GA4 property override - regression check for
    // the "second row instead of update" bug: property_id is part of the
    // UNIQUE constraint, so a naive onConflict(doNothing) would insert a
    // second ga4 row here rather than replace the placeholder.
    await runSeed(connectionString, demoSiteUrl, "properties/999888777");

    db = createDb(connectionString);

    await withTenant(db, tenantId, async (trx) => {
      const ga4Rows = await trx
        .selectFrom("tenant_properties")
        .selectAll()
        .where("provider", "=", "ga4")
        .execute();
      expect(ga4Rows).toHaveLength(1);
      expect(ga4Rows[0]?.property_id).toBe("properties/999888777");
    });

    await db.destroy();

    // 4th run: a GSC domain-property identifier diverging from the real
    // base URL (the actual real-world case this fixes) - both must be
    // stored distinctly, and re-running with a changed base URL must
    // replace the row, not duplicate it (same reasoning as GA4 above).
    await runSeed(connectionString, "sc-domain:example.com", "properties/999888777", "https://example.com");

    db = createDb(connectionString);

    await withTenant(db, tenantId, async (trx) => {
      // GSC intentionally allows multiple site_url rows per tenant (unlike
      // GA4/base_url) - a re-seed with a changed value ADDS a row rather
      // than replacing one, so check the new row exists, not that it's
      // "the" row .executeTakeFirst() happens to return first.
      const gscRow = await trx
        .selectFrom("tenant_properties")
        .selectAll()
        .where("provider", "=", "gsc")
        .where("property_id", "=", "sc-domain:example.com")
        .executeTakeFirst();
      expect(gscRow?.property_id).toBe("sc-domain:example.com");

      const baseUrlRows = await trx
        .selectFrom("tenant_properties")
        .selectAll()
        .where("provider", "=", "site")
        .where("property_type", "=", "base_url")
        .execute();
      expect(baseUrlRows).toHaveLength(1);
      expect(baseUrlRows[0]?.property_id).toBe("https://example.com");
    });

    await db.destroy();
  });
});
