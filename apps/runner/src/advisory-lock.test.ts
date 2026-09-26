import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { computeLockKey, tryAcquireAdvisoryLock, releaseAdvisoryLock } from "./advisory-lock.js";
import { createDb } from "@3eo/db";

describe("advisory-lock", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25952);
  }, 180_000);

  afterAll(async () => {
    if (testDb) {
      await testDb.teardown();
    }
  });

  it("computes a deterministic lock key", async () => {
    const key1 = await computeLockKey(testDb.db, "tenant-1", "task-1", "daily");
    const key2 = await computeLockKey(testDb.db, "tenant-1", "task-1", "daily");
    const key3 = await computeLockKey(testDb.db, "tenant-1", "task-2", "daily");

    expect(key1).toBeTypeOf("string");
    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
  });

  it("can acquire and release a lock when free", async () => {
    const lockKey = await computeLockKey(testDb.db, "tenant-1", "task-1", "daily");

    // Acquire when free
    const acquired = await tryAcquireAdvisoryLock(testDb.db, lockKey);
    expect(acquired).toBe(true);

    // Release it
    await releaseAdvisoryLock(testDb.db, lockKey);

    // Acquire again
    const acquiredAgain = await tryAcquireAdvisoryLock(testDb.db, lockKey);
    expect(acquiredAgain).toBe(true);

    // Clean up
    await releaseAdvisoryLock(testDb.db, lockKey);
  });

  it("fails to acquire the same lock concurrently and does not block", async () => {
    const lockKey = await computeLockKey(testDb.db, "tenant-concurrent", "task-concurrent", "daily");

    // Acquire lock in connection 1
    const acquired1 = await tryAcquireAdvisoryLock(testDb.db, lockKey);
    expect(acquired1).toBe(true);

    // Create a new separate connection to simulate concurrent runner tick
    const concurrentDb = createDb(`postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`);

    try {
      // Try to acquire the same lock in connection 2
      const acquired2 = await tryAcquireAdvisoryLock(concurrentDb, lockKey);
      expect(acquired2).toBe(false);
    } finally {
      await concurrentDb.destroy();
      // Release in connection 1
      await releaseAdvisoryLock(testDb.db, lockKey);
    }
  });
});
