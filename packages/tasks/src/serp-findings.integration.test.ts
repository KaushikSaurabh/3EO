import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../db/src/test-db.js";
import { withTenant } from "../../db/src/client.js";
import { syncSerpFindings } from "./serp-findings.js";
import type { StepContext } from "./types.js";

// Real Postgres on purpose: the unit tests for the two SERP tasks mock this helper,
// and a mocked db is what hid earlier upsert/RLS bugs (see AGENTS.md).
describe("syncSerpFindings against real Postgres", () => {
  let testDb: TestDb;
  let tenantId: string;
  let runId: string;
  const TASK = "rank-tracking";

  beforeAll(async () => {
    testDb = await startTestDb(25973);
    await testDb.db
      .insertInto("tasks")
      .values({ task_id: TASK, tracker_id: "TSK-TEST-SERP", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();
    const tenant = await testDb.db.insertInto("tenants").values({ name: "Serp Findings Tenant" }).returningAll().executeTakeFirstOrThrow();
    tenantId = tenant.id;
    runId = (await withTenant(testDb.db, tenantId, (trx) =>
      trx.insertInto("runs").values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron" }).returningAll().executeTakeFirstOrThrow()
    )).id;
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  const sync = (notRanked: Array<{ keyword: string; domain?: string }>, failed: string[], processed: number) =>
    withTenant(testDb.db, tenantId, (trx) =>
      syncSerpFindings(
        { tenantId, db: trx } as unknown as StepContext,
        TASK,
        runId,
        notRanked,
        failed.map((keyword) => ({ keyword, reason: "boom" })),
        processed
      )
    );

  const open = () =>
    withTenant(testDb.db, tenantId, (trx) =>
      trx.selectFrom("findings").selectAll().where("task_id", "=", TASK).where("resolved_at", "is", null).execute()
    );
  const parse = (d: unknown) => (typeof d === "string" ? JSON.parse(d) : d) as Record<string, unknown>;

  it("raises one serp_check_failed finding when nothing could be checked, and does not duplicate it", async () => {
    await sync([], ["a", "b"], 0);
    await sync([], ["a", "b"], 0);
    const rows = await open();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.finding_type).toBe("serp_check_failed");
    expect(rows[0]!.severity).toBe("warning");
    expect(parse(rows[0]!.detail).keywordsAttempted).toBe(2);
  });

  it("resolves serp_check_failed once a keyword is checked, and upserts keyword_not_ranked", async () => {
    await sync([{ keyword: "a" }], [], 1);
    await sync([{ keyword: "a" }], [], 1);
    const rows = await open();
    expect(rows.map((r) => r.finding_type)).toEqual(["keyword_not_ranked"]);
    expect(parse(rows[0]!.detail).keyword).toBe("a");
  });

  it("leaves a keyword's finding alone when that keyword FAILED this run", async () => {
    await sync([], ["a"], 1); // "a" failed, some other keyword succeeded
    expect((await open()).map((r) => parse(r.detail).keyword)).toEqual(["a"]);
  });

  it("resolves keyword_not_ranked when the keyword is checked and now ranks", async () => {
    await sync([], [], 1);
    expect(await open()).toHaveLength(0);
  });

  it("keeps separate findings per domain for the competitor benchmark", async () => {
    await sync([{ keyword: "k", domain: "x.com" }, { keyword: "k", domain: "y.com" }], [], 1);
    await sync([{ keyword: "k", domain: "x.com" }, { keyword: "k", domain: "y.com" }], [], 1);
    expect(await open()).toHaveLength(2);
    await sync([{ keyword: "k", domain: "x.com" }], [], 1);
    expect((await open()).map((r) => parse(r.detail).domain)).toEqual(["x.com"]);
  });
});
