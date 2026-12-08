import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { withTenant } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { runTick } from "./runner.js";
import { decide, monthStartUtc, BLOCKED_FINDING } from "./spend-gate.js";
import type { TaskRegistry } from "./registry.js";

describe("decide (pure rule)", () => {
  it("blocks when disabled, blocks at or over the run allowance, allows under it", () => {
    expect(decide(false, 10, 0)).toMatchObject({ allowed: false, reason: "disabled" });
    expect(decide(true, 10, 10)).toMatchObject({ allowed: false, reason: "quota_reached" });
    expect(decide(true, 10, 12)).toMatchObject({ allowed: false, reason: "quota_reached" });
    expect(decide(true, 10, 9)).toEqual({ allowed: true });
    expect(decide(true, 0, 0)).toMatchObject({ allowed: false, reason: "quota_reached" }); // enabled with no allowance = nothing may run
  });
  it("the month starts on the 1st, UTC", () => {
    expect(monthStartUtc(new Date("2026-12-31T23:59:59Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("Tier C spend gate through the real runner", () => {
  let t: TestDb;
  const NOW = new Date("2026-12-10T12:00:00Z");
  let ran = 0;
  const mod = (id: string): TaskModule => ({ taskId: id, steps: [{ name: "s", run: async (ctx) => { ran++; await ctx.usage.record("dataforseo", 0.5); return { ok: true }; } }] });
  const registry = (...ids: string[]): TaskRegistry => Object.fromEntries(ids.map((id) => [id, { module: mod(id), prepareInput: async () => ({}) }])) as unknown as TaskRegistry;

  const tenant = async (name: string, enabled: boolean, runs: number) =>
    (await t.db.insertInto("tenants").values({ name, tier_c_enabled: enabled, tier_c_monthly_task_runs: runs }).returning("id").executeTakeFirstOrThrow()).id;
  const task = (id: string, tier: "A" | "C") => t.db.insertInto("tasks").values({ task_id: id, tracker_id: `TSK-G-${id}`, tier, pillar: "SEO" }).execute();
  const schedule = (tenantId: string, taskId: string) =>
    withTenant(t.db, tenantId, (trx) => trx.insertInto("tenant_task_schedules").values({ tenant_id: tenantId, task_id: taskId, cadence: "weekly", next_run_at: new Date("2026-12-09T00:00:00Z") }).execute());
  const state = (tenantId: string, taskId: string) =>
    withTenant(t.db, tenantId, async (trx) => ({
      next: (await trx.selectFrom("tenant_task_schedules").select("next_run_at").where("task_id", "=", taskId).executeTakeFirstOrThrow()).next_run_at,
      findings: await trx.selectFrom("findings").selectAll().where("task_id", "=", taskId).where("finding_type", "=", BLOCKED_FINDING).execute(),
      runs: await trx.selectFrom("runs").select("status").execute(),
    }));
  const tick = (ids: string[]) => runTick({ db: t.db, registry: registry(...ids), now: NOW, clients: {} });

  beforeAll(async () => { t = await startTestDb(25981); await task("paid-a", "C"); await task("paid-b", "C"); await task("free-a", "A"); }, 180_000);
  afterAll(async () => { await t.teardown(); });

  it("skips a Tier C task when the brand has Tier C switched off, with a visible finding and an advanced schedule", async () => {
    const id = await tenant("Off", false, 10); await schedule(id, "paid-a"); ran = 0;
    const r = await tick(["paid-a"]);
    expect(ran).toBe(0);
    expect(r.skippedCount).toBe(1);
    const s = await state(id, "paid-a");
    expect(s.findings).toHaveLength(1);
    expect(s.findings[0]).toMatchObject({ severity: "warning", resolved_at: null });
    expect(JSON.stringify(s.findings[0]!.detail)).toContain("switched off");
    expect(s.next!.getTime()).toBeGreaterThan(new Date("2026-12-09T00:00:00Z").getTime()); // not retried on every tick
    expect(s.runs.map((x) => x.status)).toEqual(["skipped"]);
  });

  it("runs while under its allowance, then blocks once the allowance is used up, and does not stack findings", async () => {
    const id = await tenant("Budget", true, 1); await schedule(id, "paid-b"); ran = 0;
    await tick(["paid-b"]);
    expect(ran).toBe(1); // 0 of 1 runs used
    expect((await state(id, "paid-b")).findings).toHaveLength(0);

    await withTenant(t.db, id, (trx) => trx.updateTable("tenant_task_schedules").set({ next_run_at: new Date("2026-12-09T00:00:00Z") }).execute());
    await tick(["paid-b"]);
    expect(ran).toBe(1); // blocked this time
    expect((await state(id, "paid-b")).findings).toHaveLength(1);

    await withTenant(t.db, id, (trx) => trx.updateTable("tenant_task_schedules").set({ next_run_at: new Date("2026-12-09T00:00:00Z") }).execute());
    await tick(["paid-b"]);
    const s = await state(id, "paid-b");
    expect(s.findings).toHaveLength(1); // same open finding, refreshed, not a second one
    expect(JSON.stringify(s.findings[0]!.detail)).toContain("monthly allowance of paid task runs");
  });

  it("counts only this month's Tier C runs: last month's runs and this month's Tier A runs do not use the allowance", async () => {
    const id = await tenant("Month", true, 1);
    await schedule(id, "paid-a"); ran = 0;
    const old = (taskId: string, at: Date) => withTenant(t.db, id, async (trx) => {
      const run = await trx.insertInto("runs").values({ tenant_id: id, cadence: "n/a", trigger_source: "cron", status: "succeeded", finished_at: at }).returning("id").executeTakeFirstOrThrow();
      await trx.insertInto("job_run_steps").values({ tenant_id: id, run_id: run.id, task_id: taskId, step_name: "s", idempotency_key: `${id}-${taskId}-${at.getTime()}`, status: "succeeded", created_at: at }).execute();
    });
    await old("paid-b", new Date("2026-11-30T23:59:59Z")); // last month, Tier C
    await old("free-a", NOW); // this month, but Tier A
    await tick(["paid-a"]);
    expect(ran).toBe(1);
  });

  it("clears the block finding once the task is allowed to run again", async () => {
    const id = await tenant("Recover", false, 10); await schedule(id, "paid-b"); ran = 0;
    await tick(["paid-b"]);
    expect((await state(id, "paid-b")).findings).toHaveLength(1);
    await t.db.updateTable("tenants").set({ tier_c_enabled: true }).where("id", "=", id).execute();
    await withTenant(t.db, id, (trx) => trx.updateTable("tenant_task_schedules").set({ next_run_at: new Date("2026-12-09T00:00:00Z") }).execute());
    await tick(["paid-b"]);
    expect(ran).toBe(1);
    expect((await state(id, "paid-b")).findings.filter((f) => f.resolved_at === null)).toHaveLength(0);
  });

  it("never gates a non-Tier-C task, whatever the brand's Tier C setting", async () => {
    const id = await tenant("Free", false, 0); await schedule(id, "free-a"); ran = 0;
    await tick(["free-a"]);
    expect(ran).toBe(1);
  });

  it("gates each brand on its own settings and spend", async () => {
    const off = await tenant("Iso-off", false, 10);
    const on = await tenant("Iso-on", true, 10);
    await schedule(off, "paid-a"); await schedule(on, "paid-a"); ran = 0;
    await tick(["paid-a"]);
    expect(ran).toBe(1); // only the enabled brand ran
    expect((await state(off, "paid-a")).findings).toHaveLength(1);
    expect((await state(on, "paid-a")).findings).toHaveLength(0);
  });
});
