import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { withTenant } from "../../../../packages/db/src/client.js";
import { approveArtifact } from "./artifact-approval";

// Real Postgres, including row-level security: approval is the product's central human gate.
describe("approveArtifact against real Postgres", () => {
  let t: TestDb;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    t = await startTestDb(25977);
    const db = t.db;
    const [a, b] = await Promise.all([
      db.insertInto("tenants").values({ name: "A" }).returning("id").executeTakeFirstOrThrow(),
      db.insertInto("tenants").values({ name: "B" }).returning("id").executeTakeFirstOrThrow(),
    ]);
    const mkUser = (email: string) => db.insertInto("users").values({ email }).returning("id").executeTakeFirstOrThrow();
    const [u1, u2] = await Promise.all([mkUser("one@a.test"), mkUser("two@a.test")]);
    const mkRun = (tenantId: string) =>
      withTenant(db, tenantId, (trx) => trx.insertInto("runs").values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron" }).returning("id").executeTakeFirstOrThrow());
    const [runA, runB] = await Promise.all([mkRun(a.id), mkRun(b.id)]);
    const mkArtifact = (tenantId: string, runId: string, status: "pending_review" | "lint_failed" | "approved") =>
      withTenant(db, tenantId, (trx) =>
        trx.insertInto("artifacts").values({ tenant_id: tenantId, run_id: runId, kind: "monthly_report", period_start: "2026-11-01", period_end: "2026-11-30", storage_ref: "inline", content: "x", status }).returning("id").executeTakeFirstOrThrow());
    const [pending, pendingRace, failed, other] = await Promise.all([
      mkArtifact(a.id, runA.id, "pending_review"), mkArtifact(a.id, runA.id, "pending_review"),
      mkArtifact(a.id, runA.id, "lint_failed"), mkArtifact(b.id, runB.id, "pending_review"),
    ]);
    Object.assign(id, { a: a.id, b: b.id, u1: u1.id, u2: u2.id, pending: pending.id, race: pendingRace.id, failed: failed.id, other: other.id });
  }, 180_000);

  afterAll(async () => { await t.teardown(); });

  const row = (tenant: string, artifact: string) =>
    withTenant(t.db, tenant, (trx) => trx.selectFrom("artifacts").select(["status", "approved_at", "approved_by"]).where("id", "=", artifact).executeTakeFirstOrThrow());
  const approve = (role: "owner" | "admin" | "editor" | "viewer", artifactId: string, userId = id.u1!, tenantId = id.a!) =>
    approveArtifact(t.db, { tenantId, artifactId, userId, role });

  it("refuses a viewer and leaves the artifact untouched", async () => {
    expect(await approve("viewer", id.pending!)).toBe("forbidden");
    expect((await row(id.a!, id.pending!)).status).toBe("pending_review");
  });

  it.each(["owner", "admin", "editor"] as const)("lets a %s approve and records who and when", async (role) => {
    const artifact = await withTenant(t.db, id.a!, async (trx) => {
      const run = await trx.selectFrom("runs").select("id").executeTakeFirstOrThrow();
      return trx.insertInto("artifacts").values({ tenant_id: id.a!, run_id: run.id, kind: "monthly_report", period_start: "2026-10-01", period_end: "2026-10-31", storage_ref: "inline", content: "x" }).returning("id").executeTakeFirstOrThrow();
    });
    expect(await approve(role, artifact.id, id.u2!)).toBe("approved");
    const r = await row(id.a!, artifact.id);
    expect(r.status).toBe("approved");
    expect(r.approved_by).toBe(id.u2);
    expect(r.approved_at).toBeInstanceOf(Date);
  });

  it("approving twice is a no-op that keeps the first approver", async () => {
    expect(await approve("editor", id.pending!, id.u1!)).toBe("approved");
    expect(await approve("admin", id.pending!, id.u2!)).toBe("not_pending");
    expect((await row(id.a!, id.pending!)).approved_by).toBe(id.u1);
  });

  it("never approves a draft that failed lint", async () => {
    expect(await approve("owner", id.failed!)).toBe("not_pending");
    expect((await row(id.a!, id.failed!)).status).toBe("lint_failed");
  });

  it("cannot reach another brand's artifact, even by id", async () => {
    expect(await approve("owner", id.other!, id.u1!, id.a!)).toBe("not_found");
    expect((await row(id.b!, id.other!)).status).toBe("pending_review");
    expect(await approve("owner", "00000000-0000-0000-0000-000000000000")).toBe("not_found");
  });

  it("when two reviewers race, exactly one approval wins and it is recorded", async () => {
    const results = await Promise.all([approve("editor", id.race!, id.u1!), approve("admin", id.race!, id.u2!)]);
    expect(results.filter((r) => r === "approved")).toHaveLength(1);
    expect(results.filter((r) => r === "not_pending")).toHaveLength(1);
    const winner = results[0] === "approved" ? id.u1 : id.u2;
    expect((await row(id.a!, id.race!)).approved_by).toBe(winner);
  });
});
