import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "./test-db.js";
import { exploreQuery } from "./explore-query.js";
import { withTenant } from "./client.js";

describe("exploreQuery", () => {
  let testDb: TestDb;
  let tenantA: { id: string; name: string };
  let tenantB: { id: string; name: string };
  let runIdA: string;

  beforeAll(async () => {
    testDb = await startTestDb(25960);

    // Seed some data
    tenantA = await testDb.db
      .insertInto("tenants")
      .values({ name: "Explore Tenant A" })
      .returningAll()
      .executeTakeFirstOrThrow();

    tenantB = await testDb.db
      .insertInto("tenants")
      .values({ name: "Explore Tenant B" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "test-task", tracker_id: "TSK-TEST", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    // RLS tables need withTenant to insert
    const runA = await withTenant(testDb.db, tenantA.id, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantA.id, cadence: "daily", trigger_source: "manual" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );
    runIdA = runA.id;

    // Seed Metrics for Tenant A
    await withTenant(testDb.db, tenantA.id, async (trx) =>
      trx.insertInto("metrics")
        .values([
          {
            tenant_id: tenantA.id,
            task_id: "test-task",
            run_id: runIdA,
            metric_key: "clicks",
            dimensions: JSON.stringify({ page: "/home" }),
            dimensions_hash: "hash1",
            value: "100",
            period_date: "2024-01-01"
          },
          {
            tenant_id: tenantA.id,
            task_id: "test-task",
            run_id: runIdA,
            metric_key: "clicks",
            dimensions: JSON.stringify({ page: "/home" }),
            dimensions_hash: "hash2", // Use a different hash for same metric+period
            value: "150",
            period_date: "2024-01-02"
          },
          {
            tenant_id: tenantA.id,
            task_id: "test-task",
            run_id: runIdA,
            metric_key: "impressions",
            dimensions: JSON.stringify({ page: "/home" }),
            dimensions_hash: "hash3",
            value: "1000",
            period_date: "2024-01-01"
          }
        ])
        .execute()
    );

    // Seed Findings for Tenant A
    await withTenant(testDb.db, tenantA.id, async (trx) =>
      trx.insertInto("findings")
        .values([
          {
            tenant_id: tenantA.id,
            task_id: "test-task",
            run_id: runIdA,
            finding_type: "404_error",
            severity: "high",
            entity_url: "/broken",
            detail: JSON.stringify({ msg: "not found" })
          },
          {
            tenant_id: tenantA.id,
            task_id: "test-task",
            run_id: runIdA,
            finding_type: "slow_page",
            severity: "low",
            entity_url: "/slow",
            detail: JSON.stringify({ msg: "too slow" })
          }
        ])
        .execute()
    );

    // Seed Metrics for Tenant B
    const runB = await withTenant(testDb.db, tenantB.id, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantB.id, cadence: "daily", trigger_source: "manual" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    await withTenant(testDb.db, tenantB.id, async (trx) =>
      trx.insertInto("metrics")
        .values([
          {
            tenant_id: tenantB.id,
            task_id: "test-task",
            run_id: runB.id,
            metric_key: "clicks",
            dimensions: JSON.stringify({ page: "/b-home" }),
            dimensions_hash: "hash-b-1",
            value: "500",
            period_date: "2024-01-01"
          }
        ])
        .execute()
    );
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  it("throws error if tenantId is missing", async () => {
    await expect(exploreQuery(testDb.db, { tenantId: "" })).rejects.toThrow("tenantId is required");
    await expect(exploreQuery(testDb.db, { tenantId: "   " })).rejects.toThrow("tenantId is required");
  });

  it("throws error if groupBy is invalid", async () => {
    await expect(
      // @ts-expect-error deliberately passing invalid value
      exploreQuery(testDb.db, { tenantId: tenantA.id, groupBy: "year" })
    ).rejects.toThrow("Invalid groupBy value");
  });

  it("returns metrics and findings for a tenant, grouped by day", async () => {
    const res = await exploreQuery(testDb.db, { tenantId: tenantA.id });

    // Day grouping should keep 2024-01-01 and 2024-01-02 separate for clicks
    expect(res.metrics).toHaveLength(3);

    const clicks0101 = res.metrics.find(m => m.metric_key === "clicks" && new Date(m.period).toISOString().startsWith("2024-01-01"));
    expect(clicks0101).toBeDefined();
    expect(clicks0101?.value).toBe(100);

    const clicks0102 = res.metrics.find(m => m.metric_key === "clicks" && new Date(m.period).toISOString().startsWith("2024-01-02"));
    expect(clicks0102).toBeDefined();
    expect(clicks0102?.value).toBe(150);

    expect(res.findings).toHaveLength(2);
    const findingTypes = res.findings.map(f => f.finding_type).sort();
    expect(findingTypes).toEqual(["404_error", "slow_page"]);
  });

  it("aggregates metrics correctly when grouped by week", async () => {
    // 2024-01-01 is a Monday. Grouping by week should sum the clicks from 01-01 and 01-02.
    const res = await exploreQuery(testDb.db, {
      tenantId: tenantA.id,
      groupBy: "week"
    });

    // We should only have 1 row for clicks (100 + 150 = 250)
    // and 1 row for impressions (1000)
    expect(res.metrics).toHaveLength(2);

    const clicksWeekly = res.metrics.find(m => m.metric_key === "clicks");
    expect(clicksWeekly?.value).toBe(250);
  });

  it("filters metrics by metricKeys", async () => {
    const res = await exploreQuery(testDb.db, {
      tenantId: tenantA.id,
      metricKeys: ["impressions"]
    });

    expect(res.metrics).toHaveLength(1);
    expect(res.metrics[0]?.metric_key).toBe("impressions");
  });

  it("filters findings by findingTypes", async () => {
    const res = await exploreQuery(testDb.db, {
      tenantId: tenantA.id,
      findingTypes: ["404_error"]
    });

    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.finding_type).toBe("404_error");
  });

  it("enforces RLS: does not return data from other tenants", async () => {
    // Query for Tenant A shouldn't return Tenant B's data
    const resA = await exploreQuery(testDb.db, { tenantId: tenantA.id });
    const hasTenantBData = resA.metrics.some(m => m.dimensions && (m.dimensions as Record<string, unknown>).page === "/b-home");
    expect(hasTenantBData).toBe(false);

    // Query for Tenant B shouldn't return Tenant A's data
    const resB = await exploreQuery(testDb.db, { tenantId: tenantB.id });
    expect(resB.metrics).toHaveLength(1);
    expect(resB.metrics[0]?.value).toBe(500);
    expect(resB.findings).toHaveLength(0); // Tenant B has no findings
  });
});
