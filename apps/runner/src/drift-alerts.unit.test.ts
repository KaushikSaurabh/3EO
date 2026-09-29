import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { withTenant } from "@3eo/db";
import { detectAndAlertDrift } from "./drift-alerts.js";
import { defaultLogger } from "./runner.js";

describe("drift alerts", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25960);
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  const clearDb = async () => {
    // Rely on CASCADE to clear metrics from tenants and runs
    await testDb.db.executeQuery(
      import("kysely").then(({ sql }) => sql`TRUNCATE TABLE tenants CASCADE;`.compile(testDb.db)) as any
    );
    await testDb.db.executeQuery(
      import("kysely").then(({ sql }) => sql`TRUNCATE TABLE tasks CASCADE;`.compile(testDb.db)) as any
    );
  };

  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearDb();
  });

  afterEach(async () => {
    await clearDb();
  });

  it("fires alerts when drift exceeds threshold", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const tenantId = tenant.id;

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "ai-citation-tracking", tracker_id: "TSK-1", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const oldRun = await withTenant(testDb.db, tenantId, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    const newRun = await withTenant(testDb.db, tenantId, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron", status: "running" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    await withTenant(testDb.db, tenantId, async (trx) => {
      await trx.insertInto("metrics")
        .values({
          tenant_id: tenantId,
          task_id: "ai-citation-tracking",
          run_id: oldRun.id,
          metric_key: "ai_citation_visibility",
          dimensions: JSON.stringify({}),
          dimensions_hash: "none",
          value: "0.40", // 40%
          period_date: "2026-09-01",
        })
        .execute();

      await trx.insertInto("metrics")
        .values({
          tenant_id: tenantId,
          task_id: "ai-citation-tracking",
          run_id: newRun.id,
          metric_key: "ai_citation_visibility",
          dimensions: JSON.stringify({}),
          dimensions_hash: "none",
          value: "0.61", // 61%
          period_date: "2026-09-02",
        })
        .execute();
    });

    await withTenant(testDb.db, tenantId, async (trx) => {
      await detectAndAlertDrift(
        trx,
        tenantId,
        newRun.id,
        { slackWebhookUrl: "https://slack.example.com/webhook", telegramBotToken: "tg-token", telegramChatId: "tg-chat" },
        defaultLogger
      );
    });

    // wait for flush
    await new Promise(r => setTimeout(r, 10));

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://slack.example.com/webhook",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("swung up by 21.0% (from 40.0% to 61.0%)"),
      })
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.telegram.org/bottg-token/sendMessage",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("swung up by 21.0% (from 40.0% to 61.0%)"),
      })
    );

    vi.unstubAllGlobals();
  });

  it("does not fire alerts when drift is below threshold", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const tenantId = tenant.id;

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "ai-citation-tracking", tracker_id: "TSK-1", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const oldRun = await withTenant(testDb.db, tenantId, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    const newRun = await withTenant(testDb.db, tenantId, async (trx) =>
      trx.insertInto("runs")
        .values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron", status: "running" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    await withTenant(testDb.db, tenantId, async (trx) => {
      await trx.insertInto("metrics")
        .values({
          tenant_id: tenantId,
          task_id: "ai-citation-tracking",
          run_id: oldRun.id,
          metric_key: "ai_citation_visibility",
          dimensions: JSON.stringify({}),
          dimensions_hash: "none",
          value: "0.40", // 40%
          period_date: "2026-09-01",
        })
        .execute();

      await trx.insertInto("metrics")
        .values({
          tenant_id: tenantId,
          task_id: "ai-citation-tracking",
          run_id: newRun.id,
          metric_key: "ai_citation_visibility",
          dimensions: JSON.stringify({}),
          dimensions_hash: "none",
          value: "0.50", // 50%, delta 10%
          period_date: "2026-09-02",
        })
        .execute();
    });

    await withTenant(testDb.db, tenantId, async (trx) => {
      await detectAndAlertDrift(
        trx,
        tenantId,
        newRun.id,
        { slackWebhookUrl: "https://slack.example.com/webhook", telegramBotToken: "tg-token", telegramChatId: "tg-chat" },
        defaultLogger
      );
    });

    await new Promise(r => setTimeout(r, 10));

    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
