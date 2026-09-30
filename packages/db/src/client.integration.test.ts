import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "./test-db.js";
import { withTenant } from "./client.js";

describe("createDb: DATE columns round-trip as strings", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25972);
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  it("returns metrics.period_date as a plain string, not a JS Date", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Date Parser Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "gsc-health", tracker_id: "TSK-018", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron" })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("metrics")
        .values({
          tenant_id: tenant.id,
          task_id: "gsc-health",
          run_id: run.id,
          metric_key: "gsc_clicks",
          dimensions_hash: "test",
          value: "42",
          period_date: "2026-09-15",
          dimensions: "{}",
        })
        .execute(),
    );

    const row = await withTenant(testDb.db, tenant.id, (trx) =>
      trx.selectFrom("metrics").select("period_date").executeTakeFirstOrThrow(),
    );

    // Regression test: pg's default DATE parser returns a JS Date object
    // (midnight local time, silently shifting the calendar day outside
    // UTC) despite the Kysely schema documenting period_date as a plain
    // string - which crashed apps/web's Overview page on
    // .localeCompare() (a string-only method) the moment real data was
    // charted.
    expect(typeof row.period_date).toBe("string");
    expect(row.period_date).toBe("2026-09-15");
  });
});
