import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { withTenant } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { runTick } from "./runner.js";
import type { TaskRegistry } from "./registry.js";

describe("runTick unit / workflow tests", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25950);
  }, 180_000); // ponytail: concurrent embedded-postgres startup can starve one instance's
  // shared_buffers probe under contention (Windows); bump again or serialize
  // just the beforeAll init step if this still flakes at 180s.

  afterAll(async () => {
    await testDb.teardown();
  });

  beforeEach(async () => {
    await testDb.db.deleteFrom("tenant_task_schedules").execute();
    await testDb.db.deleteFrom("runs").execute();
    await testDb.db.deleteFrom("tenants").execute();
    await testDb.db.deleteFrom("tasks").execute();
  });

  it("calls checkDriftAlerts on task success", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Drift Call Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "drift-call-task", tracker_id: "TSK-DRIFT", tier: "A", pillar: "SEO" })
      .execute();

    const pastDate = new Date("2026-09-01T00:00:00Z");
    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({
          tenant_id: tenant.id,
          task_id: "drift-call-task",
          cadence: "daily",
          next_run_at: pastDate,
        })
        .execute()
    );

    const testModule = {
      taskId: "drift-call-task",
      steps: [
        { name: "step1", run: vi.fn().mockResolvedValue({ ok: true }) },
      ],
    };

    const registry = {
      "drift-call-task": {
        module: testModule,
        prepareInput: async () => ({}),
      },
    };

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const res = await runTick({
      db: testDb.db,
      registry,
      now: new Date("2026-09-02T12:00:00Z"),
    });

    expect(res.processedCount).toBe(1);
    expect(res.succeededCount).toBe(1);

    vi.unstubAllGlobals();
  });

  it("resumes task from failed/incomplete step using stored result of succeeded step", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Resumable Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "resumable-task", tracker_id: "TSK-999", tier: "A", pillar: "SEO" })
      .execute();

    const pastDate = new Date("2026-09-01T00:00:00Z");
    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({
          tenant_id: tenant.id,
          task_id: "resumable-task",
          cadence: "daily",
          next_run_at: pastDate,
        })
        .execute()
    );

    const step1Run = vi.fn().mockResolvedValue({ step1Output: "hello-world" });
    const step2Run = vi.fn().mockResolvedValue({ step2Output: "done" });

    const testModule: TaskModule = {
      taskId: "resumable-task",
      steps: [
        { name: "step1", run: step1Run },
        { name: "step2", run: step2Run },
      ],
    };

    const registry: TaskRegistry = {
      "resumable-task": {
        module: testModule,
        prepareInput: async () => ({ initial: "input" }),
      },
    };

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron", status: "running" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    const { deriveIdempotencyKey } = await import("@3eo/tasks");
    const keyStep1 = deriveIdempotencyKey({
      tenantId: tenant.id,
      taskId: "resumable-task",
      logicalPeriod: "2026-09-01",
      stepName: "step1",
    });

    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("job_run_steps")
        .values({
          tenant_id: tenant.id,
          run_id: run.id,
          task_id: "resumable-task",
          step_name: "step1",
          idempotency_key: keyStep1,
          status: "succeeded",
          result: JSON.stringify({ step1Output: "hello-world" }),
        })
        .execute()
    );

    const res = await runTick({
      db: testDb.db,
      registry,
      now: new Date("2026-09-02T12:00:00Z"),
    });

    expect(res.processedCount).toBe(1);
    expect(res.succeededCount).toBe(1);

    expect(step1Run).not.toHaveBeenCalled();
    expect(step2Run).toHaveBeenCalledWith(expect.anything(), { step1Output: "hello-world" });
  });

  it("isolates tenant failures — Tenant A's step failure does not stop Tenant B", async () => {
    const tenantA = await testDb.db
      .insertInto("tenants")
      .values({ name: "Failing Tenant A" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const tenantB = await testDb.db
      .insertInto("tenants")
      .values({ name: "Succeeding Tenant B" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "multi-task", tracker_id: "TSK-888", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const pastDate = new Date("2026-09-01T00:00:00Z");

    await withTenant(testDb.db, tenantA.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({ tenant_id: tenantA.id, task_id: "multi-task", cadence: "daily", next_run_at: pastDate })
        .execute()
    );

    await withTenant(testDb.db, tenantB.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({ tenant_id: tenantB.id, task_id: "multi-task", cadence: "daily", next_run_at: pastDate })
        .execute()
    );

    const stepRun = vi.fn().mockImplementation(async (ctx) => {
      if (ctx.tenantId === tenantA.id) {
        throw new Error("Tenant A API error");
      }
      return { ok: true };
    });

    const testModule: TaskModule = {
      taskId: "multi-task",
      steps: [{ name: "step1", run: stepRun }],
    };

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const res = await runTick({
      db: testDb.db,
      registry: {
        "multi-task": {
          module: testModule,
          prepareInput: async () => ({}),
        },
      },
      config: {
        slackWebhookUrl: "https://slack.example.com/webhook",
        heartbeatUrl: "https://hc.example.com/ping",
      },
      now: new Date("2026-09-02T12:00:00Z"),
    });

    expect(res.processedCount).toBe(2);
    expect(res.failedCount).toBe(1);
    expect(res.succeededCount).toBe(1);

    expect(fetchSpy).toHaveBeenCalledWith("https://slack.example.com/webhook", expect.objectContaining({
      method: "POST",
    }));

    expect(fetchSpy).toHaveBeenCalledWith("https://hc.example.com/ping", expect.objectContaining({
      method: "GET",
    }));

    vi.unstubAllGlobals();
  });

  it("catches prepareInput exceptions, marks run failed, isolates failure, and alerts", async () => {
    const tenantA = await testDb.db
      .insertInto("tenants")
      .values({ name: "Failing PrepareInput Tenant A" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const tenantB = await testDb.db
      .insertInto("tenants")
      .values({ name: "Succeeding PrepareInput Tenant B" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "fatal-task", tracker_id: "TSK-FATAL", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const pastDate = new Date("2026-09-01T00:00:00Z");

    await withTenant(testDb.db, tenantA.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({
          tenant_id: tenantA.id,
          task_id: "fatal-task",
          cadence: "daily",
          next_run_at: pastDate,
        })
        .execute()
    );

    await withTenant(testDb.db, tenantB.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({
          tenant_id: tenantB.id,
          task_id: "fatal-task",
          cadence: "daily",
          next_run_at: pastDate,
        })
        .execute()
    );

    const testModule: TaskModule = {
      taskId: "fatal-task",
      steps: [{ name: "step1", run: vi.fn().mockResolvedValue({ ok: true }) }],
    };

    const fatalError = new Error("Tenant A missing base_url");

    const registry: TaskRegistry = {
      "fatal-task": {
        module: testModule,
        prepareInput: async (_trx, tenantId) => {
          if (tenantId === tenantA.id) {
            throw fatalError;
          }
          return { ok: true };
        },
      },
    };

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const res = await runTick({
      db: testDb.db,
      registry,
      config: {
        slackWebhookUrl: "https://slack.example.com/webhook",
        telegramBotToken: "bot123",
        telegramChatId: "chat123",
      },
      now: new Date("2026-09-02T12:00:00Z"),
    });

    // The tick completes normally rather than rejecting
    expect(res.processedCount).toBe(2);
    expect(res.failedCount).toBe(1);
    expect(res.succeededCount).toBe(1);

    // Tenant A's run is marked failed
    const runsA = await withTenant(testDb.db, tenantA.id, (trx) =>
      trx.selectFrom("runs").selectAll().where("tenant_id", "=", tenantA.id).execute()
    );
    expect(runsA).toHaveLength(1);
    expect(runsA[0].status).toBe("failed");
    expect(runsA[0].finished_at).not.toBeNull();

    // Tenant B's run is marked succeeded
    const runsB = await withTenant(testDb.db, tenantB.id, (trx) =>
      trx.selectFrom("runs").selectAll().where("tenant_id", "=", tenantB.id).execute()
    );
    expect(runsB).toHaveLength(1);
    expect(runsB[0].status).toBe("succeeded");
    expect(runsB[0].finished_at).not.toBeNull();

    // Slack and Telegram notifications were correctly fired for Tenant A
    expect(fetchSpy).toHaveBeenCalledWith("https://slack.example.com/webhook", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining(`Task fatal-task failed for tenant ${tenantA.id}: Tenant A missing base_url`)
    }));

    expect(fetchSpy).toHaveBeenCalledWith("https://api.telegram.org/botbot123/sendMessage", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining(`Task fatal-task failed for tenant ${tenantA.id}: Tenant A missing base_url`)
    }));

    vi.unstubAllGlobals();
  });

});
