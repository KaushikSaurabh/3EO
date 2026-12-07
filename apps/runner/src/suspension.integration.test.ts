import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { withTenant } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { runTick } from "./runner.js";
import type { TaskRegistry } from "./registry.js";

// Offboarding: after suspend_at passes, a brand's scheduled tasks stop; nothing is deleted.
describe("tenant suspension through the real runner", () => {
  let t: TestDb;
  const NOW = new Date("2026-12-10T12:00:00Z");
  const DUE = new Date("2026-12-09T00:00:00Z");
  let ran = 0;
  const module: TaskModule = { taskId: "susp-task", steps: [{ name: "s", run: async () => { ran++; return { ok: true }; } }] };
  const registry = { "susp-task": { module, prepareInput: async () => ({}) } } as unknown as TaskRegistry;

  const brand = async (name: string, suspendAt: Date | null) => {
    const id = (await t.db.insertInto("tenants").values({ name, suspend_at: suspendAt } as never).returning("id").executeTakeFirstOrThrow()).id;
    await withTenant(t.db, id, (trx) => trx.insertInto("tenant_task_schedules").values({ tenant_id: id, task_id: "susp-task", cadence: "daily", next_run_at: DUE }).execute());
    return id;
  };
  const tick = () => runTick({ db: t.db, registry, now: NOW, clients: {} });
  const next = (id: string) => withTenant(t.db, id, async (trx) => (await trx.selectFrom("tenant_task_schedules").select("next_run_at").executeTakeFirstOrThrow()).next_run_at);
  const runs = (id: string) => withTenant(t.db, id, (trx) => trx.selectFrom("runs").select("status").execute());

  beforeAll(async () => {
    t = await startTestDb(25982);
    await t.db.insertInto("tasks").values({ task_id: "susp-task", tracker_id: "TSK-SUSP", tier: "A", pillar: "SEO" }).execute();
  }, 180_000);
  afterAll(async () => { await t.teardown(); });

  it("stops a suspended brand's tasks, with no run recorded and the schedule untouched", async () => {
    const id = await brand("Gone", new Date("2026-12-01T00:00:00Z")); ran = 0;
    const r = await tick();
    expect(ran).toBe(0);
    expect(r.skippedCount).toBe(1);
    expect(await runs(id)).toEqual([]);
    expect((await next(id))!.toISOString()).toBe(DUE.toISOString());
  });

  it("keeps running a brand during its grace period, and an active brand (suspend_at empty)", async () => {
    await brand("Leaving", new Date("2026-12-31T00:00:00Z")); await brand("Active", null); ran = 0;
    await tick();
    expect(ran).toBe(2);
  });

  it("resumes the same schedule when the brand is reactivated", async () => {
    const id = await brand("Back", new Date("2026-12-01T00:00:00Z"));
    await tick();
    expect(await runs(id)).toEqual([]); // suspended: nothing ran for this brand
    await t.db.updateTable("tenants").set({ suspend_at: null }).where("id", "=", id).execute();
    await tick();
    expect((await runs(id)).map((x) => x.status)).toEqual(["succeeded"]); // reactivated: same schedule resumes
  });

  it("a suspended brand does not stop other brands in the same tick", async () => {
    const gone = await brand("Gone2", new Date("2026-11-01T00:00:00Z")); const live = await brand("Live2", null);
    const r = await tick();
    expect((await runs(live)).map((x) => x.status)).toEqual(["succeeded"]);
    expect(await runs(gone)).toEqual([]);
    expect(r.skippedCount).toBeGreaterThanOrEqual(1);
  });
});
