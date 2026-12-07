import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../db/src/test-db.js";
import { withTenant } from "../../db/src/client.js";
import { monthlyReportTask } from "./monthly-report/index.js";
import { auditReportTask } from "./audit-report/index.js";
import type { StepContext } from "./types.js";

describe("Deliverable Modules Integration Test against real Postgres", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25952);
  }, 180_000); // ponytail: concurrent embedded-postgres startup can starve one instance's
  // shared_buffers probe under contention (Windows); bump again or serialize
  // just the beforeAll init step if this still flakes at 180s.

  afterAll(async () => {
    await testDb.teardown();
  });

  it("proves 'reads, doesn't fetch' contract — composes monthly and audit reports from DB facts without external clients", async () => {
    // Seed tasks that metrics/findings will reference
    await testDb.db
      .insertInto("tasks")
      .values([
        { task_id: "gsc-health", tracker_id: "TSK-018", tier: "A", pillar: "SEO" },
        { task_id: "sitemap-review", tracker_id: "TSK-004", tier: "A", pillar: "SEO" },
        { task_id: "schema-validation", tracker_id: "TSK-009", tier: "A", pillar: "SEO" },
        { task_id: "gsc-technical-health", tracker_id: "TSK-002", tier: "A", pillar: "SEO" },
        { task_id: "ai-crawler-audit", tracker_id: "TSK-001", tier: "A", pillar: "AEO" },
      ])
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    // 1. Create test tenant and run
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Deliverables Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "monthly", trigger_source: "cron" })
        .returningAll()
        .executeTakeFirstOrThrow()
    );

    // 2. Seed metrics table with historical facts (current vs previous period)
    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("metrics")
        .values([
          // Current period metrics (2026-08-01 to 2026-08-30)
          {
            tenant_id: tenant.id,
            task_id: "gsc-health",
            run_id: run.id,
            metric_key: "gsc_clicks",
            dimensions: JSON.stringify({}),
            dimensions_hash: "none",
            value: "500",
            period_date: "2026-08-05",
          },
          {
            tenant_id: tenant.id,
            task_id: "gsc-health",
            run_id: run.id,
            metric_key: "gsc_clicks",
            dimensions: JSON.stringify({}),
            dimensions_hash: "none",
            value: "700",
            period_date: "2026-08-20",
          },
          {
            tenant_id: tenant.id,
            task_id: "gsc-health",
            run_id: run.id,
            metric_key: "gsc_position",
            dimensions: JSON.stringify({}),
            dimensions_hash: "none",
            value: "8.5",
            period_date: "2026-08-15",
          },
          // Previous period metrics (2026-07-02 to 2026-07-31)
          {
            tenant_id: tenant.id,
            task_id: "gsc-health",
            run_id: run.id,
            metric_key: "gsc_clicks",
            dimensions: JSON.stringify({}),
            dimensions_hash: "none",
            value: "800",
            period_date: "2026-07-15",
          },
          {
            tenant_id: tenant.id,
            task_id: "gsc-health",
            run_id: run.id,
            metric_key: "gsc_position",
            dimensions: JSON.stringify({}),
            dimensions_hash: "none",
            value: "12.0",
            period_date: "2026-07-20",
          },
        ])
        .execute()
    );

    // 3. Seed findings table with facts for monitor & audit tasks
    await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("findings")
        .values([
          {
            tenant_id: tenant.id,
            task_id: "sitemap-review",
            run_id: run.id,
            finding_type: "orphan_page",
            severity: "HIGH",
            entity_url: "https://example.com/orphan",
            detail: JSON.stringify({ reason: "Not in sitemap" }),
            first_seen_at: new Date("2026-08-05T10:00:00Z"),
            last_seen_at: new Date("2026-08-05T10:00:00Z"),
          },
          {
            tenant_id: tenant.id,
            task_id: "schema-validation",
            run_id: run.id,
            finding_type: "invalid_schema_type",
            severity: "CRITICAL",
            entity_url: "https://example.com/blog/1",
            detail: JSON.stringify({ error: "Unknown type" }),
            first_seen_at: new Date("2026-08-10T12:00:00Z"),
            last_seen_at: new Date("2026-08-10T12:00:00Z"),
          },
        ])
        .execute()
    );

    // 4. Construct StepContext with EMPTY clients to prove zero API dependency
    const dummyLogger = {
      info: () => {},
      warn: () => {},
      error: () => {},
    };
    const dummyUsage = {
      record: async () => {},
    };

    const ctx: StepContext = {
      tenantId: tenant.id,
      db: testDb.db,
      logger: dummyLogger,
      usage: dummyUsage,
      clients: {}, // Explicitly NO API clients provided!
    };

    // 5. Run monthlyReportTask (TSK-024)
    const monthlyStep = monthlyReportTask.steps[0]!;
    const monthlyResult = (await withTenant(testDb.db, tenant.id, (trx) =>
      monthlyStep.run({ ...ctx, db: trx }, {
        runId: run.id,
        periodStart: "2026-08-01",
        periodEnd: "2026-08-30",
      })
    )) as { artifactId: string; content: unknown };

    expect(monthlyResult.artifactId).toBeDefined();

    // Verify artifact written to DB
    const monthlyArtifact = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .selectFrom("artifacts")
        .where("id", "=", monthlyResult.artifactId)
        .selectAll()
        .executeTakeFirstOrThrow()
    );

    expect(monthlyArtifact.kind).toBe("monthly_report");
    expect(monthlyArtifact.tenant_id).toBe(tenant.id);
    expect(monthlyArtifact.run_id).toBe(run.id);

    const parsedMonthlyContent = JSON.parse(monthlyArtifact.storage_ref);
    expect(parsedMonthlyContent.period).toEqual({ start: "2026-08-01", end: "2026-08-30" });
    expect(parsedMonthlyContent.headline.totalMetricsTracked).toBe(2);

    // 6. Run auditReportTask (DEL-005)
    const auditStep = auditReportTask.steps[0]!;
    const auditResult = (await withTenant(testDb.db, tenant.id, (trx) =>
      auditStep.run({ ...ctx, db: trx }, {
        runId: run.id,
        periodStart: "2026-08-01",
        periodEnd: "2026-08-30",
      })
    )) as { artifactId: string; content: unknown };

    expect(auditResult.artifactId).toBeDefined();

    // Verify artifact written to DB
    const auditArtifact = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .selectFrom("artifacts")
        .where("id", "=", auditResult.artifactId)
        .selectAll()
        .executeTakeFirstOrThrow()
    );

    expect(auditArtifact.kind).toBe("audit_report");
    expect(auditArtifact.tenant_id).toBe(tenant.id);
    expect(auditArtifact.run_id).toBe(run.id);

    const parsedAuditContent = JSON.parse(auditArtifact.storage_ref);
    expect(parsedAuditContent.version).toBe(2);
    expect(parsedAuditContent.summary.openIssues).toBe(2);
    // critical and high both read as "needs attention" (the old report bucketed by a different vocabulary)
    expect(parsedAuditContent.summary.openByTier.attention).toBe(2);
  });
});
