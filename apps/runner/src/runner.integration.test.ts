import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { createDb, withTenant } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { runTick } from "./runner.js";
import type { TaskRegistry } from "./registry.js";

describe("runner advisory-lock concurrency integration test against real Postgres", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25435);
  }, 180_000); // ponytail: concurrent embedded-postgres startup can starve one instance's
  // shared_buffers probe under contention (Windows); bump again or serialize
  // just the beforeAll init step if this still flakes at 180s.

  afterAll(async () => {
    await testDb.teardown();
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
      const now = new Date("2026-09-02T12:00:00Z");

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
