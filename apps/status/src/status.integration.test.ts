import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../packages/db/src/test-db.js";
import { withTenant } from "@3eo/db";
import { fetchStatusData } from "./data.js";
import { renderStatusHtml } from "./render.js";
import { createStatusServer } from "./index.js";

describe("Status app integration tests", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    // Dedicated port to avoid collision with other suites' embedded-postgres
    // instances - see scripts/kill-stray-test-pg.mjs for the full port map.
    testDb = await startTestDb(25955);
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  it("fetches seeded runs, steps, findings, and metrics and renders them in HTML", async () => {
    // 1. Seed tenant and task
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Status Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await testDb.db
      .insertInto("tasks")
      .values({
        task_id: "gsc-health",
        tracker_id: "TSK-018",
        tier: "A",
        pillar: "SEO",
      })
      .onConflict((oc) => oc.column("task_id").doNothing())
      .execute();

    // 2. Seed run
    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({
          tenant_id: tenant.id,
          cadence: "daily",
          trigger_source: "cron",
          status: "failed",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // 3. Seed step with last_error
    const step = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("job_run_steps")
        .values({
          tenant_id: tenant.id,
          run_id: run.id,
          task_id: "gsc-health",
          step_name: "fetch_gsc_data",
          status: "failed",
          attempts: 3,
          last_error: "GSC API rate limit exceeded",
          idempotency_key: "test-status-step-key-1",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // 4. Seed finding
    const finding = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("findings")
        .values({
          tenant_id: tenant.id,
          task_id: "gsc-health",
          run_id: run.id,
          finding_type: "coverage_error",
          severity: "high",
          entity_url: "https://example.com/broken-page",
          detail: JSON.stringify({ error: "404 Not Found" }),
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // 5. Seed metric
    const metric = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("metrics")
        .values({
          tenant_id: tenant.id,
          task_id: "gsc-health",
          run_id: run.id,
          metric_key: "gsc.clicks",
          dimensions_hash: "test-dimensions-hash",
          value: "142",
          period_date: "2026-09-01",
          dimensions: JSON.stringify({ country: "USA" }),
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // Fetch status data directly using query module
    const data = await fetchStatusData(testDb.db, 50);

    expect(data.runs.some((r) => r.id === run.id)).toBe(true);
    expect(data.steps.some((s) => s.id === step.id)).toBe(true);
    expect(data.findings.some((f) => f.id === finding.id)).toBe(true);
    expect(data.metrics.some((m) => String(m.id) === String(metric.id))).toBe(
      true,
    );

    // Render HTML and assert exact values appear in the output
    const html = renderStatusHtml(data);

    expect(html).toContain(run.id);
    expect(html).toContain(tenant.id);
    expect(html).toContain("Status Test Tenant");
    expect(html).toContain("gsc-health");
    expect(html).toContain("fetch_gsc_data");
    expect(html).toContain("GSC API rate limit exceeded");
    expect(html).toContain("coverage_error");
    expect(html).toContain("https://example.com/broken-page");
    expect(html).toContain("gsc.clicks");
    expect(html).toContain("142");
    expect(html).toContain("2026-09-01");
  });

  it("handles HTTP GET / and GET /healthz routes correctly", async () => {
    const server = createStatusServer(testDb.db);

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Test GET /healthz
      const healthRes = await fetch(`${baseUrl}/healthz`);
      expect(healthRes.status).toBe(200);
      const healthBody = await healthRes.text();
      expect(healthBody).toBe("OK");

      // Test GET /
      const mainRes = await fetch(`${baseUrl}/`);
      expect(mainRes.status).toBe(200);
      expect(mainRes.headers.get("content-type")).toContain("text/html");
      const mainBody = await mainRes.text();
      expect(mainBody).toContain("Internal System Status");
      expect(mainBody).toContain("Recent Runs");

      // Test 404 for unknown route
      const notFoundRes = await fetch(`${baseUrl}/unknown`);
      expect(notFoundRes.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("handles artifacts listing and approval route", async () => {
    // 1. Seed tenant
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Artifact Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    // 2. Seed run
    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({
          tenant_id: tenant.id,
          cadence: "monthly",
          trigger_source: "cron",
          status: "succeeded",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // 3. Seed artifact in pending_review state
    const artifact = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("artifacts")
        .values({
          tenant_id: tenant.id,
          run_id: run.id,
          kind: "test_report",
          period_start: "2026-09-01",
          period_end: "2026-09-30",
          storage_ref: "inline",
          content:
            "This is a preview content that should be truncated eventually if it was too long but this is short.",
          status: "pending_review",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    // Render HTML and assert artifact appears
    const data = await fetchStatusData(testDb.db, 50);
    const html = renderStatusHtml(data);
    expect(html).toContain(artifact.id);
    expect(html).toContain("test_report");
    expect(html).toContain("pending_review");
    expect(html).toContain("This is a preview content");
    expect(html).toContain(`action="/artifacts/${artifact.id}/approve"`);

    // 4. Test approval route
    const server = createStatusServer(testDb.db);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const approveRes = await fetch(
        `${baseUrl}/artifacts/${artifact.id}/approve`,
        {
          method: "POST",
          // fetch() follows redirects by default, which would transparently
          // land on "/" and report ITS 200, not the approve route's own 302 -
          // the exact mistake this test was written to catch. Same fix as the
          // manual verification scripts used earlier this project.
          redirect: "manual",
        },
      );
      expect(approveRes.status).toBe(302);
      expect(approveRes.headers.get("location")).toBe("/");

      // Verify DB update - must go through withTenant() same as the approve
      // route itself. A bare query here is exactly the mistake already
      // caught once in this project's own throwaway verification scripts:
      // post the 0005 RLS NULLIF fix, an unscoped query no longer crashes,
      // it just correctly sees zero rows (tenant_id compares against NULL).
      const updatedArtifact = await withTenant(testDb.db, tenant.id, (trx) =>
        trx
          .selectFrom("artifacts")
          .where("id", "=", artifact.id)
          .selectAll()
          .executeTakeFirstOrThrow(),
      );

      expect(updatedArtifact.status).toBe("approved");
      expect(updatedArtifact.approved_at).not.toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("rejects the approve route without the correct x-status-secret header when STATUS_APPROVE_SECRET is set", async () => {
    const tenant = await testDb.db
      .insertInto("tenants")
      .values({ name: "Secret Gate Test Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const run = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("runs")
        .values({ tenant_id: tenant.id, cadence: "monthly", trigger_source: "cron", status: "succeeded" })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    const artifact = await withTenant(testDb.db, tenant.id, (trx) =>
      trx
        .insertInto("artifacts")
        .values({
          tenant_id: tenant.id,
          run_id: run.id,
          kind: "test_report",
          period_start: "2026-09-01",
          period_end: "2026-09-30",
          storage_ref: "inline",
          status: "pending_review",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    const previousSecret = process.env.STATUS_APPROVE_SECRET;
    process.env.STATUS_APPROVE_SECRET = "test-shared-secret";
    try {
      const server = createStatusServer(testDb.db);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        // No header at all -> 401, and the artifact must NOT be approved
        const noHeaderRes = await fetch(`${baseUrl}/artifacts/${artifact.id}/approve`, {
          method: "POST",
          redirect: "manual",
        });
        expect(noHeaderRes.status).toBe(401);

        // Wrong header value -> also 401
        const wrongHeaderRes = await fetch(`${baseUrl}/artifacts/${artifact.id}/approve`, {
          method: "POST",
          redirect: "manual",
          headers: { "x-status-secret": "not-the-right-secret" },
        });
        expect(wrongHeaderRes.status).toBe(401);

        const stillPending = await withTenant(testDb.db, tenant.id, (trx) =>
          trx.selectFrom("artifacts").where("id", "=", artifact.id).selectAll().executeTakeFirstOrThrow(),
        );
        expect(stillPending.status).toBe("pending_review");

        // Correct header -> succeeds exactly like the unsecured case
        const correctHeaderRes = await fetch(`${baseUrl}/artifacts/${artifact.id}/approve`, {
          method: "POST",
          redirect: "manual",
          headers: { "x-status-secret": "test-shared-secret" },
        });
        expect(correctHeaderRes.status).toBe(302);

        const nowApproved = await withTenant(testDb.db, tenant.id, (trx) =>
          trx.selectFrom("artifacts").where("id", "=", artifact.id).selectAll().executeTakeFirstOrThrow(),
        );
        expect(nowApproved.status).toBe("approved");
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      // process.env coerces undefined to the STRING "undefined" (truthy) on
      // direct assignment - delete when it was unset, or the auth gate
      // leaks into every test that runs after this one in the same file.
      if (previousSecret === undefined) {
        delete process.env.STATUS_APPROVE_SECRET;
      } else {
        process.env.STATUS_APPROVE_SECRET = previousSecret;
      }
    }
  });

  it("filters by tenant_id and renders summary strip", async () => {
    const tenant1 = await testDb.db
      .insertInto("tenants")
      .values({ name: "Filter Tenant 1" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const tenant2 = await testDb.db
      .insertInto("tenants")
      .values({ name: "Filter Tenant 2" })
      .returningAll()
      .executeTakeFirstOrThrow();

    const run1 = await withTenant(testDb.db, tenant1.id, (trx) =>
      trx
        .insertInto("runs")
        .values({
          tenant_id: tenant1.id,
          cadence: "daily",
          trigger_source: "cron",
          status: "succeeded",
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );

    await withTenant(testDb.db, tenant2.id, (trx) =>
      trx
        .insertInto("runs")
        .values({
          tenant_id: tenant2.id,
          cadence: "weekly",
          trigger_source: "manual",
          status: "failed",
        })
        .execute(),
    );

    await withTenant(testDb.db, tenant1.id, (trx) =>
      trx
        .insertInto("findings")
        .values([
          {
            tenant_id: tenant1.id,
            task_id: "gsc-health",
            run_id: run1.id,
            finding_type: "error1",
            severity: "high",
            detail: "{}",
          },
          {
            tenant_id: tenant1.id,
            task_id: "gsc-health",
            run_id: run1.id,
            finding_type: "error2",
            severity: "low",
            detail: "{}",
          },
        ])
        .execute(),
    );

    await withTenant(testDb.db, tenant1.id, (trx) =>
      trx
        .insertInto("artifacts")
        .values({
          tenant_id: tenant1.id,
          run_id: run1.id,
          kind: "audit",
          period_start: "2026-10-01",
          period_end: "2026-10-31",
          storage_ref: "inline",
          status: "pending_review",
        })
        .execute(),
    );

    const data = await fetchStatusData(testDb.db, 50, tenant1.id);
    const html = renderStatusHtml(data);

    // Tenant Switcher
    expect(html).toContain(`href="/?tenant_id=${tenant1.id}"`);
    expect(html).toContain(`href="/?tenant_id=${tenant2.id}"`);

    // Check for summary strip elements
    expect(html).toContain("1 high");
    expect(html).toContain("1 low");

    // We expect the pending artifacts count in the summary area
    // The exact HTML depends on the template but we can assert the count and label
    expect(html).toContain("Pending Artifacts");

    // Validate we're filtering rows
    expect(html).toContain("Filter Tenant 1");
    // Only the navigation link should have tenant 2 name, table rows should not
    // We check that the tenant 2 run failed state doesn't appear in the table
    // or we check that tenant 2 ID only appears in the nav strip (href).
    const tenant2Occurrences = (html.match(new RegExp(tenant2.id, "g")) || [])
      .length;
    // Exactly 1 occurrence in the href link in the navigation
    expect(tenant2Occurrences).toBe(1);
  });

  it("renders all clear summary state correctly", async () => {
    const tenant3 = await testDb.db
      .insertInto("tenants")
      .values({ name: "All Clear Tenant" })
      .returningAll()
      .executeTakeFirstOrThrow();

    await withTenant(testDb.db, tenant3.id, (trx) =>
      trx
        .insertInto("runs")
        .values({
          tenant_id: tenant3.id,
          cadence: "daily",
          trigger_source: "cron",
          status: "succeeded",
        })
        .execute(),
    );

    const data = await fetchStatusData(testDb.db, 50, tenant3.id);
    const html = renderStatusHtml(data);

    expect(html).toContain("0 Open Findings");
  });

  it("handles GET /healthz db failure correctly", async () => {
    const failingDb = testDb.db.withoutPlugins();
    (failingDb as any).getExecutor = () => ({
      executeQuery: () => Promise.reject(new Error("Connection failed"))
    });

    const server = createStatusServer(failingDb as any);

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/healthz`);
      expect(healthRes.status).toBe(500);
      const healthBody = await healthRes.text();
      expect(healthBody).toContain("Database connection failure");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("handles artifacts listing and approval route edge cases (404 and 500)", async () => {
    // We add a dummy tenant so db.selectFrom("tenants") yields results,
    // which pushes the handler past the initial tenant fetch and into the withTenant update loop.
    await testDb.db
      .insertInto("tenants")
      .values({ name: "Dummy Tenant for 404 test" })
      .execute();

    const server = createStatusServer(testDb.db);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 404 Case: non-existent id
      const approveRes404 = await fetch(
        `${baseUrl}/artifacts/00000000-0000-0000-0000-000000000000/approve`,
        { method: "POST", redirect: "manual" },
      );
      expect(approveRes404.status).toBe(404);
      const notFoundBody = await approveRes404.text();
      expect(notFoundBody).toContain("Artifact not found");

    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("handles artifacts approval route db failure (500)", async () => {
    // 500 Case: simulated DB failure.
    // We add a dummy tenant first so the loop executes.
    await testDb.db
      .insertInto("tenants")
      .values({ name: "Dummy Tenant for 500 test" })
      .execute();

    // Clone DB instance and override getExecutor to reject executions.
    // In index.ts the db call starts with `await db.selectFrom("tenants")` before withTenant
    // so we need this level of executeQuery to fail.
    const failingDb = testDb.db.withoutPlugins();
    const originalExecutor = failingDb.getExecutor();
    (failingDb as any).getExecutor = () => ({
      ...originalExecutor,
      executeQuery: () => {
        // We reject the query so that the 500 route is hit
        return Promise.reject(new Error("Simulated DB Failure"));
      }
    });

    // Also, if withTenant throws it might be caught differently, but returning a Promise.reject
    // at the query execution level will surface to the main catch block.
    // For good measure, we can just replace selectFrom directly.
    failingDb.selectFrom = () => {
      throw new Error("Simulated DB Failure");
    }

    // Make sure we pass the customized DB instance
    const server = createStatusServer(failingDb as any);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const approveRes500 = await fetch(
        `${baseUrl}/artifacts/00000000-0000-0000-0000-000000000000/approve`,
        { method: "POST", redirect: "manual" },
      );
      expect(approveRes500.status).toBe(500);
      const failBody = await approveRes500.text();
      expect(failBody).toContain("Failed to approve artifact: Simulated DB Failure");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
