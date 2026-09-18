import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { createDb, withTenant } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { runTick } from "./runner.js";
import type { TaskRegistry } from "./registry.js";

describe("runner advisory-lock concurrency integration test against real Postgres", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25951);
  }, 180_000); // ponytail: concurrent embedded-postgres startup can starve one instance's
  // shared_buffers probe under contention (Windows); bump again or serialize
  // just the beforeAll init step if this still flakes at 180s.

  afterAll(async () => {
    await testDb.teardown();
  });

  it("skips scheduled tasks for suspended tenants but runs them for tenants in a grace period", async () => {
    // 1. Setup tenants (Active, Grace Period, Suspended)
    const activeTenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Active Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const gracePeriodTenant = await testDb.db
      .insertInto("tenants")
      .values({
        name: "Grace Period Tenant",
        suspend_at: new Date("2026-09-30T00:00:00Z"), // Future date
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const suspendedTenant = await testDb.db
      .insertInto("tenants")
      .values({
        name: "Suspended Tenant",
        suspend_at: new Date("2026-09-01T00:00:00Z"), // Past date
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    // 2. Setup tasks and schedules
    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "test-task", tracker_id: "TSK-001", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const dueTime = new Date("2026-09-02T00:00:00Z");

    const scheduleValues = [activeTenant, gracePeriodTenant, suspendedTenant].map((t) => ({
      tenant_id: t.id,
      task_id: "test-task",
      cadence: "daily" as const,
      next_run_at: dueTime,
    }));

    // Must be scoped per-tenant for RLS
    for (const sv of scheduleValues) {
      await withTenant(testDb.db, sv.tenant_id, (trx) =>
        trx.insertInto("tenant_task_schedules").values(sv).execute()
      );
    }

    const dummyModule: TaskModule = {
      taskId: "test-task",
      steps: [{ name: "step1", run: async () => ({ done: true }) }],
    };

    const registry: TaskRegistry = {
      "test-task": { module: dummyModule, prepareInput: async () => ({}) },
    };

    const appConnStr = `postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`;
    const dbApp = createDb(appConnStr);

    try {
      const now = new Date("2026-09-02T12:00:00Z"); // After dueTime, but before grace period ends
      const result = await runTick({ db: dbApp, registry, now });

      // Processed: Active, Grace Period. Skipped: Suspended
      expect(result.processedCount).toBe(2);
      expect(result.skippedCount).toBe(1);
      expect(result.succeededCount).toBe(2);

      // Verify Suspended tenant has no runs
      const suspendedRunsCount = await withTenant(testDb.db, suspendedTenant.id, (trx) =>
        trx
          .selectFrom("runs")
          .select((eb) => eb.fn.count("id").as("count"))
          .executeTakeFirstOrThrow()
      );
      expect(Number(suspendedRunsCount.count)).toBe(0);

      // Verify Grace Period tenant has 1 run
      const gracePeriodRunsCount = await withTenant(testDb.db, gracePeriodTenant.id, (trx) =>
        trx
          .selectFrom("runs")
          .select((eb) => eb.fn.count("id").as("count"))
          .executeTakeFirstOrThrow()
      );
      expect(Number(gracePeriodRunsCount.count)).toBe(1);
    } finally {
      await dbApp.destroy();
    }
  });

  it("verifies advisory lock prevents overlapping executions across two concurrent runTick invocations", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Concurrent Lock Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "lock-test-task", tracker_id: "TSK-777", tier: "A", pillar: "SEO" })
      .execute();

    const dueTime = new Date("2026-09-01T00:00:00Z");
    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("tenant_task_schedules")
        .values({
          tenant_id: tenant.id,
          task_id: "lock-test-task",
          cadence: "daily",
          next_run_at: dueTime,
        })
        .execute()
    );

    let stepExecutionCount = 0;
    const slowModule: TaskModule = {
      taskId: "lock-test-task",
      steps: [
        {
          name: "slow-step",
          run: async () => {
            stepExecutionCount++;
            await new Promise((resolve) => setTimeout(resolve, 300));
            return { done: true };
          },
        },
      ],
    };

    const registry: TaskRegistry = {
      "lock-test-task": {
        module: slowModule,
        prepareInput: async () => ({}),
      },
    };

    const appConnStr = `postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`;
    const db1 = createDb(appConnStr);
    const db2 = createDb(appConnStr);

    try {
      // Use a date that is clearly past the scheduled run time
      // The lock test expects ONLY the lock-test-task to be runnable
      // But the previous test in this suite seeds tasks for "test-task" due at "2026-09-02"
      // If we use "2026-09-02T12:00:00Z" here, it will ALSO run the "test-task" seeded by the first test.
      // Since testDb is shared, let's use a run date specific to this test
      // and update the dueTime above
      const now = new Date("2026-09-02T12:00:00Z");

      // To fix the shared DB state, we only want the lock-test-task to run. We can clear other schedules or just make sure this task is due very recently and use a timestamp that doesn't trigger the previous test's schedules. But the previous test also used 2026-09-02.
      // The easier way is to just delete schedules for the other test.
      await testDb.db.deleteFrom("tenant_task_schedules").where("task_id", "!=", "lock-test-task").execute();

      const [res1, res2] = await Promise.all([
        runTick({ db: db1, registry, now }),
        runTick({ db: db2, registry, now }),
      ]);

      const totalProcessed = res1.processedCount + res2.processedCount;
      const totalSkipped = res1.skippedCount + res2.skippedCount;
      const totalSucceeded = res1.succeededCount + res2.succeededCount;

      expect(totalProcessed).toBe(1);
      expect(totalSkipped).toBe(1);
      expect(totalSucceeded).toBe(1);
      expect(stepExecutionCount).toBe(1);

      const runsCount = await withTenant(testDb.db, tenant.id, (trx) =>
        trx
          .selectFrom("runs")
          .select((eb) => eb.fn.count("id").as("count"))
          .executeTakeFirstOrThrow()
      );
      expect(Number(runsCount.count)).toBe(1);
    } finally {
      await db1.destroy();
      await db2.destroy();
    }
  });
});
