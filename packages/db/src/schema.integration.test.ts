import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "kysely";
import pg from "pg";
import { startTestDb, type TestDb } from "./test-db.js";
import { withTenant } from "./client.js";

// Real Postgres via embedded-postgres — first run downloads binaries.
describe("Database schema & migrations against a real Postgres", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25953);
  }, 180_000); // ponytail: concurrent embedded-postgres startup can starve one instance's
  // shared_buffers probe under contention (Windows); bump again or serialize
  // just the beforeAll init step if this still flakes at 180s.

  afterAll(async () => {
    await testDb.teardown();
  });

  it("creates every Phase-1 table including artifacts", async () => {
    const rows = await sql<{ table_name: string }>`
      select table_name from information_schema.tables
      where table_schema = 'public'
    `.execute(testDb.db);
    const names = rows.rows.map((r) => r.table_name).sort();
    expect(names).toEqual(
      [
        "_migrations",
        "article_requests",
        "artifacts",
        "findings",
        "job_run_steps",
        "member_brand_access",
        "metrics",
        "organization_invites",
        "organization_members",
        "organizations",
        "runs",
        "tasks",
        "tenant_properties",
        "tenant_task_schedules",
        "tenants",
        "usage_ledger",
        "users",
      ].sort()
    );
  });

  it("organization/membership schema (migration 0023) round-trips and cascades correctly", async () => {
    const org = await testDb.db
      .insertInto("organizations")
      .values({ name: "Test Org" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const owner = await testDb.db
      .insertInto("users")
      .values({ email: "owner@example.com" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const editor = await testDb.db
      .insertInto("users")
      .values({ email: "editor@example.com" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const ownerMember = await testDb.db
      .insertInto("organization_members")
      .values({ organization_id: org.id, user_id: owner.id, role: "owner" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const editorMember = await testDb.db
      .insertInto("organization_members")
      .values({ organization_id: org.id, user_id: editor.id, role: "editor" })
      .returningAll()
      .executeTakeFirstOrThrow();

    // Brand = tenant, now owned by this org.
    const brand = await testDb.db
      .insertInto("tenants")
      .values({ name: "Owned Brand", organization_id: org.id })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(brand.organization_id).toBe(org.id);
    expect(brand.reporting_timezone).toBe("UTC");
    expect(brand.tier_c_enabled).toBe(false);

    // Editor only sees brands with an explicit grant - owner needs none.
    await testDb.db
      .insertInto("member_brand_access")
      .values({ organization_member_id: editorMember.id, tenant_id: brand.id })
      .execute();

    const editorAccess = await testDb.db
      .selectFrom("member_brand_access")
      .where("organization_member_id", "=", editorMember.id)
      .selectAll()
      .execute();
    expect(editorAccess).toHaveLength(1);
    expect(editorAccess[0]?.tenant_id).toBe(brand.id);

    const invite = await testDb.db
      .insertInto("organization_invites")
      .values({
        organization_id: org.id,
        email: "new-viewer@example.com",
        role: "viewer",
        invited_by: owner.id,
        token: "test-token-1",
        expires_at: new Date(Date.now() + 86400000),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    expect(invite.accepted_at).toBeNull();

    // Deleting the organization must cascade to members and the invite, but
    // the brand (tenant) itself must survive with organization_id cleared to
    // NULL - a brand is never destroyed by removing its org, only orphaned.
    await testDb.db.deleteFrom("organizations").where("id", "=", org.id).execute();

    const remainingMembers = await testDb.db
      .selectFrom("organization_members")
      .where("id", "in", [ownerMember.id, editorMember.id])
      .selectAll()
      .execute();
    expect(remainingMembers).toHaveLength(0);

    const remainingInvites = await testDb.db
      .selectFrom("organization_invites")
      .where("id", "=", invite.id)
      .selectAll()
      .execute();
    expect(remainingInvites).toHaveLength(0);

    const survivingBrand = await testDb.db
      .selectFrom("tenants")
      .where("id", "=", brand.id)
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(survivingBrand.organization_id).toBeNull();
  });

  it("seeds monthly-report and audit-report tasks", async () => {
    const tasks = await testDb.db
      .selectFrom("tasks")
      .where("task_id", "in", ["monthly-report", "audit-report"])
      .selectAll()
      .execute();
    expect(tasks).toHaveLength(2);
    expect(tasks.map((t) => t.task_id).sort()).toEqual(["audit-report", "monthly-report"]);
  });

  it("enforces the idempotency UNIQUE constraint — a second insert with the same key is rejected, not duplicated", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Idempotency Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "gsc-health", tracker_id: "TSK-018", tier: "A", pillar: "SEO" })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "daily", trigger_source: "cron" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    const key = "fixed-idempotency-key-for-test";

    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("job_run_steps")
        .values({
          tenant_id: tenant.id,
          run_id: run.id,
          task_id: "gsc-health",
          step_name: "fetch",
          idempotency_key: key,
        })
        .execute()
    );

    // Second insert with the SAME key must be rejected by the DB, not silently duplicated.
    await expect(
      withTenant(testDb.db, tenant.id, (trx) =>
        trx
          .insertInto("job_run_steps")
          .values({
            tenant_id: tenant.id,
            run_id: run.id,
            task_id: "gsc-health",
            step_name: "fetch",
            idempotency_key: key,
          })
          .execute()
      )
    ).rejects.toThrow();

    const count = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .selectFrom("job_run_steps")
        .where("idempotency_key", "=", key)
        .select(sql<number>`count(*)`.as("n"))
        .executeTakeFirstOrThrow()
    );
    expect(Number(count.n)).toBe(1);
  });

  it("RLS actually isolates tenants — setting app.current_tenant_id to tenant A hides tenant B's rows, even though they exist", async () => {
    const tenantA = await testDb.db
      .insertInto("tenants")
      .values({ name: "Tenant A" })
      .returningAll()
      .executeTakeFirstOrThrow();
    const tenantB = await testDb.db
      .insertInto("tenants")
      .values({ name: "Tenant B" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await withTenant(testDb.db, tenantA.id, (trx) =>
      trx
        .insertInto("tenant_properties")
        .values({
          tenant_id: tenantA.id,
          provider: "gsc",
          property_type: "site_url",
          property_id: "https://tenant-a.example.com/",
        })
        .execute()
    );
    await withTenant(testDb.db, tenantB.id, (trx) =>
      trx
        .insertInto("tenant_properties")
        .values({
          tenant_id: tenantB.id,
          provider: "gsc",
          property_type: "site_url",
          property_id: "https://tenant-b.example.com/",
        })
        .execute()
    );

    // Scoped to tenant A: only tenant A's row should be visible, even though
    // tenant B's row genuinely exists in the same table.
    const visibleToA = await withTenant(testDb.db, tenantA.id, (trx) =>
      trx.selectFrom("tenant_properties").selectAll().execute()
    );
    expect(visibleToA).toHaveLength(1);
    expect(visibleToA[0]?.tenant_id).toBe(tenantA.id);

    const visibleToB = await withTenant(testDb.db, tenantB.id, (trx) =>
      trx.selectFrom("tenant_properties").selectAll().execute()
    );
    expect(visibleToB).toHaveLength(1);
    expect(visibleToB[0]?.tenant_id).toBe(tenantB.id);
  });

  it("pg_try_advisory_lock genuinely blocks a second concurrent holder", async () => {
    // Two real, separate connections — this is what "overlapping cron runs"
    // actually looks like at the Postgres level.
    const connA = new pg.Client({
      connectionString: `postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`,
    });
    const connB = new pg.Client({
      connectionString: `postgres://app_user:app_user@localhost:${testDb.port}/threeeo_test`,
    });
    await connA.connect();
    await connB.connect();

    try {
      const lockKey = 42;
      const first = await connA.query("select pg_try_advisory_lock($1) as ok", [lockKey]);
      expect(first.rows[0].ok).toBe(true);

      // A second, independent session trying the SAME key must fail while A holds it.
      const second = await connB.query("select pg_try_advisory_lock($1) as ok", [lockKey]);
      expect(second.rows[0].ok).toBe(false);

      await connA.query("select pg_advisory_unlock($1)", [lockKey]);

      // Now that A released it, B can acquire it.
      const third = await connB.query("select pg_try_advisory_lock($1) as ok", [lockKey]);
      expect(third.rows[0].ok).toBe(true);
      await connB.query("select pg_advisory_unlock($1)", [lockKey]);
    } finally {
      await connA.end();
      await connB.end();
    }
  });
});
