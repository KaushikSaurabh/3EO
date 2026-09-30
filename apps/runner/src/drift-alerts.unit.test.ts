import { withTenant } from "@3eo/db";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { checkDriftAlerts } from "./drift-alerts.js";
import type { Logger } from "@3eo/tasks";
import type { RunnerConfig } from "./runner.js";

const mockLogger: Logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

describe("drift-alerts", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25962); // Use a distinct port - 25960 is explore-query's, 25961 got poisoned by an orphaned process during local verification
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  beforeEach(async () => {
    // Exact cleanup order to prevent FK issues: metrics, then schedules/runs, then tenants, then tasks.
    await testDb.db.deleteFrom("metrics").execute();
    await testDb.db.deleteFrom("tenant_task_schedules").execute();
    await testDb.db.deleteFrom("runs").execute();
    await testDb.db.deleteFrom("tenants").execute();
    await testDb.db.deleteFrom("tasks").execute();
  });

  it("fires alert when AI Citation Visibility decreases beyond threshold", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Drift Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "drift-task", tracker_id: "TSK-DR", tier: "A", pillar: "SEO" })
      .execute();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    // Previous metric
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_visibility",
        dimensions: "{}",
        dimensions_hash: "none",
        value: "60",
        period_date: "2026-09-01",
      }).execute());

    // Current metric - dropped by more than threshold (60 -> 35, diff 25)
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_visibility",
        dimensions: "{}",
        dimensions_hash: "none",
        value: "35",
        period_date: "2026-09-02",
      }).execute());

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const config: RunnerConfig = {
      slackWebhookUrl: "https://slack.example.com/drift",
      telegramBotToken: "test-bot-token",
      telegramChatId: "test-chat-id",
    };

    await checkDriftAlerts(testDb.db, tenant.id, run.id, config, mockLogger);

    expect(fetchSpy).toHaveBeenCalledWith("https://slack.example.com/drift", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("decreased by 25 points")
    }));

    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("telegram"), expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("decreased by 25 points")
    }));

    vi.unstubAllGlobals();
  });

  it("does not fire alert when drift is under threshold", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Drift Test Tenant 2" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "drift-task", tracker_id: "TSK-DR", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    // Previous metric
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_share_of_voice",
        dimensions: "{}",
        dimensions_hash: "none",
        value: "50",
        period_date: "2026-09-01",
      }).execute());

    // Current metric - increased by under threshold (50 -> 65, diff 15)
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_share_of_voice",
        dimensions: "{}",
        dimensions_hash: "none",
        value: "65",
        period_date: "2026-09-02",
      }).execute());

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const config: RunnerConfig = {
      slackWebhookUrl: "https://slack.example.com/drift",
    };

    await checkDriftAlerts(testDb.db, tenant.id, run.id, config, mockLogger);

    expect(fetchSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("fires alert when AI Citation Share of Voice increases beyond threshold", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Drift Test Tenant 3" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "drift-task", tracker_id: "TSK-DR", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    // Previous metric
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_share_of_voice",
        dimensions: JSON.stringify({ model: "chatgpt" }),
        dimensions_hash: "hash_chatgpt",
        value: "10",
        period_date: "2026-09-01",
      }).execute());

    // Current metric - increased by exactly threshold (10 -> 30, diff 20)
    await withTenant(testDb.db, tenant.id, (trx) => trx.insertInto("metrics").values({
        tenant_id: tenant.id,
        task_id: "drift-task",
        run_id: run.id,
        metric_key: "ai_citation_share_of_voice",
        dimensions: JSON.stringify({ model: "chatgpt" }),
        dimensions_hash: "hash_chatgpt",
        value: "30",
        period_date: "2026-09-02",
      }).execute());

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const config: RunnerConfig = {
      slackWebhookUrl: "https://slack.example.com/drift",
    };

    await checkDriftAlerts(testDb.db, tenant.id, run.id, config, mockLogger);

    expect(fetchSpy).toHaveBeenCalledWith("https://slack.example.com/drift", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("increased by 20 points")
    }));

    // Check if the dimensions were correctly serialized in the message
    expect(fetchSpy).toHaveBeenCalledWith("https://slack.example.com/drift", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("model: chatgpt")
    }));

    vi.unstubAllGlobals();
  });
});
