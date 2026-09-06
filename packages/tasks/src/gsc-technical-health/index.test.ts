import { describe, it, expect, vi } from "vitest";
import { gscTechnicalHealthTask, toFindingsRows } from "./index.js";
import type { GscUrlInspectionResult } from "../types.js";

// Real phrases Google's URL Inspection API actually returns for
// coverageState (confirmed against a live inspection result) - not the
// ALL_CAPS enum-style strings the original code (wrongly) assumed.
const sampleInspectionResults: GscUrlInspectionResult[] = [
  {
    inspectionUrl: "https://example.com/good-page",
    verdict: "PASS",
    coverageState: "Submitted and indexed",
  },
  {
    inspectionUrl: "https://example.com/broken-page",
    verdict: "FAIL",
    coverageState: "Not found (404)",
    pageFetchState: "NOT_FOUND",
  },
  {
    inspectionUrl: "https://example.com/noindex-page",
    verdict: "NEUTRAL",
    coverageState: "Excluded by 'noindex' tag",
  },
];

describe("toFindingsRows (pure)", () => {
  it("filters out healthy URLs (verdict PASS) and creates findings for issues", () => {
    const rows = toFindingsRows(sampleInspectionResults, {
      tenantId: "t1",
      taskId: "gsc-technical-health",
      runId: "r1",
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.entity_url).toBe("https://example.com/broken-page");
    expect(rows[0]?.finding_type).toBe("crawl_error");
    expect(rows[0]?.severity).toBe("error");

    expect(rows[1]?.entity_url).toBe("https://example.com/noindex-page");
    expect(rows[1]?.finding_type).toBe("indexing_issue");
    expect(rows[1]?.severity).toBe("warning");
  });

  it("creates a canonical mismatch finding when userCanonical differs from googleCanonical", () => {
    const results: GscUrlInspectionResult[] = [
      {
        inspectionUrl: "https://example.com/page-a",
        verdict: "PASS",
        coverageState: "Submitted and indexed",
        userCanonical: "https://example.com/page-a",
        googleCanonical: "https://example.com/page-canonical",
      },
    ];

    const rows = toFindingsRows(results, {
      tenantId: "t1",
      taskId: "gsc-technical-health",
      runId: "r1",
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.entity_url).toBe("https://example.com/page-a");
    expect(rows[0]?.finding_type).toBe("indexing_issue");
    expect(rows[0]?.severity).toBe("warning");
    expect(rows[0]?.detail).toMatchObject({
      issue: "canonical_mismatch",
      userCanonical: "https://example.com/page-a",
      googleCanonical: "https://example.com/page-canonical",
    });
  });

  it("stamps every finding with tenant_id, task_id, run_id", () => {
    const rows = toFindingsRows(sampleInspectionResults, {
      tenantId: "tenant-123",
      taskId: "gsc-technical-health",
      runId: "run-456",
    });

    for (const r of rows) {
      expect(r.tenant_id).toBe("tenant-123");
      expect(r.task_id).toBe("gsc-technical-health");
      expect(r.run_id).toBe("run-456");
    }
  });

  it("returns empty array when no issues are present", () => {
    const healthy: GscUrlInspectionResult[] = [
      { inspectionUrl: "https://example.com/", verdict: "PASS", coverageState: "Submitted and indexed" },
    ];
    expect(toFindingsRows(healthy, { tenantId: "t1", taskId: "gsc-technical-health", runId: "r1" })).toEqual([]);
  });
});

describe("gscTechnicalHealthTask.steps[0] (fetch)", () => {
  it("calls inspectUrl for each url in urlsToInspect array", async () => {
    const inspectUrl = vi.fn().mockImplementation(async (_siteUrl, inspectionUrl) => ({
      inspectionUrl,
      verdict: "PASS",
      coverageState: "Submitted and indexed",
    }));

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { gsc: { inspectUrl, fetchSearchAnalytics: vi.fn() } },
    };

    const result = await gscTechnicalHealthTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-1",
      urlsToInspect: ["https://example.com/", "https://example.com/about"],
    });

    expect(inspectUrl).toHaveBeenCalledTimes(2);
    expect(inspectUrl).toHaveBeenNthCalledWith(1, "https://example.com/", "https://example.com/");
    expect(inspectUrl).toHaveBeenNthCalledWith(2, "https://example.com/", "https://example.com/about");
    expect(result).toEqual({
      results: [
        { inspectionUrl: "https://example.com/", verdict: "PASS", coverageState: "Submitted and indexed" },
        { inspectionUrl: "https://example.com/about", verdict: "PASS", coverageState: "Submitted and indexed" },
      ],
      runId: "run-1",
    });
  });

  it("throws clear error if gsc client is missing", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    await expect(
      gscTechnicalHealthTask.steps[0]!.run(ctx as never, {
        siteUrl: "https://example.com/",
        runId: "run-1",
        urlsToInspect: ["https://example.com/"],
      })
    ).rejects.toThrow(/gsc client is not configured/);
  });
});

describe("gscTechnicalHealthTask.steps[1] (write)", () => {
  it("does not touch DB if there are no findings", async () => {
    const db = {};
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await gscTechnicalHealthTask.steps[1]!.run(ctx as never, {
      results: [{ inspectionUrl: "https://example.com/", verdict: "PASS", coverageState: "Submitted and indexed" }],
      runId: "run-1",
    });

    expect(result).toEqual({ processed: 0, updated: 0, inserted: 0 });
  });

  it("inserts new finding when no active existing finding exists", async () => {
    const insertExecute = vi.fn().mockResolvedValue(undefined);
    const insertValues = vi.fn().mockReturnValue({ execute: insertExecute });
    const insertInto = vi.fn().mockReturnValue({ values: insertValues });

    const selectTakeFirst = vi.fn().mockResolvedValue(undefined);
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectFrom = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue(whereChain),
      }),
    });

    const db = {
      selectFrom,
      insertInto,
      updateTable: vi.fn(),
    };

    const ctx = {
      tenantId: "00000000-0000-0000-0000-000000000001",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await gscTechnicalHealthTask.steps[1]!.run(ctx as never, {
      results: [
        {
          inspectionUrl: "https://example.com/404",
          verdict: "FAIL",
          coverageState: "NOT_FOUND_404",
        },
      ],
      runId: "run-1",
    });

    expect(insertInto).toHaveBeenCalledWith("findings");
    expect(result).toEqual({ processed: 1, updated: 0, inserted: 1 });
  });

  it("updates existing finding last_seen_at when active finding exists", async () => {
    const updateExecute = vi.fn().mockResolvedValue(undefined);
    const updateWhere = vi.fn().mockReturnValue({ execute: updateExecute });
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    const updateTable = vi.fn().mockReturnValue({ set: updateSet });

    const selectTakeFirst = vi.fn().mockResolvedValue({ id: "finding-existing-1" });
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectFrom = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue(whereChain),
      }),
    });

    const db = {
      selectFrom,
      insertInto: vi.fn(),
      updateTable,
    };

    const ctx = {
      tenantId: "00000000-0000-0000-0000-000000000001",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await gscTechnicalHealthTask.steps[1]!.run(ctx as never, {
      results: [
        {
          inspectionUrl: "https://example.com/404",
          verdict: "FAIL",
          coverageState: "NOT_FOUND_404",
        },
      ],
      runId: "run-2",
    });

    expect(updateTable).toHaveBeenCalledWith("findings");
    expect(result).toEqual({ processed: 1, updated: 1, inserted: 0 });
  });
});
