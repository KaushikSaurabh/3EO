import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../db/src/test-db.js";
import { withTenant } from "../../../db/src/client.js";
import * as rankTrackingMod from "./index.js";
import { vi } from "vitest";

import type { StepContext } from "../types.js";

describe("Rank Tracking Integration Test against real Postgres", () => {
  let testDb: TestDb;



  beforeAll(async () => {
    testDb = await startTestDb(25964);
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  it("writes valid metrics for ranked keywords and findings for unranked keywords without Postgres type error", async () => {
    await testDb.db
      .insertInto("tasks")
      .values([
        { task_id: "rank-tracking", tracker_id: "TSK-TEST-RANK", tier: "A", pillar: "SEO" },
      ])
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Rank Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    const dummyLogger = {
      info: () => {},
      warn: () => {},
      error: () => {},
    };
    const dummyUsage = {
      record: async () => {},
    };

    const mockClients = {
      dataforseo: {
        postSerpTask: async (keyword: string) => {
          return { data: `task-${keyword}`, costUsd: 0.05 };
        },
        isSerpTaskReady: async (_taskId: string) => {
          return { data: true, costUsd: 0.01 };
        },
        getSerpResult: async (taskId: string) => {
          if (taskId === "task-ranked-keyword") {
            return {
              data: [
                { domain: "mysite.com", rankAbsolute: 3, rankGroup: 1, title: "1", url: "1", description: "1" }
              ],
              costUsd: 0.1
            };
          } else {
             // unranked keyword
             return {
              data: [
                { domain: "other.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "1", description: "1" }
              ],
              costUsd: 0.1
            };
          }
        },
      }
    };

    const ctx: StepContext = {
      tenantId: tenant.id,
      db: testDb.db,
      logger: dummyLogger,
      usage: dummyUsage,
      clients: mockClients as any,
    };

    const trackStep = rankTrackingMod.rankTrackingTask.steps[0]!;
    vi.spyOn(rankTrackingMod, 'sleep').mockResolvedValue(undefined);

    // To avoid sleep timeouts in integration test without fake timers,
    // we can use a custom context mock or mock the sleep function.
    // However, vitest vi is not good inside integration tests with DB.
    // The rankTrackingTask doesn't have a way to inject sleep.
    // We will just wait. The timeout is 60s max. We increase test timeout.
    await withTenant(testDb.db, tenant.id, async (trx) => {
      await trackStep.run({ ...ctx, db: trx }, {
        runId: run.id,
        keywords: ["ranked-keyword", "unranked-keyword"],
        locationCode: 2840,
        languageCode: "en",
        siteDomain: "mysite.com"
      });
    });

    const metrics = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .selectFrom("metrics")
        .where("task_id", "=", "rank-tracking")
        .where("run_id", "=", run.id)
        .selectAll()
        .execute()
    );

    expect(metrics).toHaveLength(1);
    expect(metrics[0].value).toBe("3.000000"); // NUMERIC(20, 6)

    const findings = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .selectFrom("findings")
        .where("task_id", "=", "rank-tracking")
        .where("run_id", "=", run.id)
        .selectAll()
        .execute()
    );

    expect(findings).toHaveLength(1);
    expect(findings[0].finding_type).toBe("keyword_not_ranked");
    const detail = typeof findings[0].detail === 'string' ? JSON.parse(findings[0].detail) : findings[0].detail;
    expect(detail.keyword).toBe("unranked-keyword");

  }, 60000);
});
