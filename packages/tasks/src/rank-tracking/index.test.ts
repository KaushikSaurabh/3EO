import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { rankTrackingTask, toMetricsRows } from "./index.js";
import type { SerpResult } from "../types.js";
import { syncSerpFindings } from "../serp-findings.js";

// The findings sync is tested against real Postgres in serp-findings.integration.test.ts;
// here we only check what this task hands it.
vi.mock("../serp-findings.js", () => ({ syncSerpFindings: vi.fn().mockResolvedValue(undefined) }));

describe("toMetricsRows", () => {
  it("produces correctly formatted metric rows", () => {
    const data = [
      { keyword: "seo tools", rankAbsolute: 5 },
    ];
    const out = toMetricsRows(data, { tenantId: "t1", taskId: "rank-tracking", runId: "r1" });
    
    expect(out).toHaveLength(1);
    expect(out[0]!.metric_key).toBe("serp_rank_position");
    expect(out[0]!.value).toBe("5");
    expect(out[0]!.dimensions).toEqual(JSON.stringify({ keyword: "seo tools" }));
  });
});

describe("rankTrackingTask.steps[0]", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const setupMocks = () => {
    const postSerpTask = vi.fn().mockResolvedValue({ data: "task-123", costUsd: 0.05 });
    const isSerpTaskReady = vi.fn();
    const getSerpResult = vi.fn();
    
    const executeMetrics = vi.fn().mockResolvedValue(undefined);
    const onConflictArg = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn().mockReturnThis() };
    const valuesMetrics = vi.fn().mockReturnValue({
      onConflict: vi.fn((cb: (oc: typeof onConflictArg) => unknown) => {
        cb(onConflictArg);
        return { execute: executeMetrics };
      }),
    });
    
    const valuesFindings = vi.fn().mockReturnValue({
      execute: vi.fn().mockResolvedValue(undefined),
    });
    const insertInto = vi.fn((table: string) => {
      if (table === "metrics") return { values: valuesMetrics };
      if (table === "findings") return { values: valuesFindings };
      throw new Error(`Unexpected table: ${table}`);
    });
    
    const db = { insertInto };
    const recordUsage = vi.fn().mockResolvedValue(undefined);
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger,
      usage: { record: recordUsage },
      clients: { dataforseo: { postSerpTask, isSerpTaskReady, getSerpResult } as any },
    };

    return { ctx, postSerpTask, isSerpTaskReady, getSerpResult, insertInto, recordUsage, logger, valuesMetrics, valuesFindings };
  };

  it("happy path: finds ranked domain and writes metric", async () => {
    const { ctx, isSerpTaskReady, getSerpResult, insertInto, recordUsage, valuesMetrics } = setupMocks();
    
    isSerpTaskReady
      .mockResolvedValueOnce({ data: false, costUsd: 0.01 })
      .mockResolvedValueOnce({ data: true, costUsd: 0.01 });

    const sampleSerpResult: SerpResult[] = [
      { domain: "other.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "url1", description: "d1" },
      { domain: "mysite.com", rankAbsolute: 2, rankGroup: 2, title: "2", url: "url2", description: "d2" },
    ];
    getSerpResult.mockResolvedValue({ data: sampleSerpResult, costUsd: 0.1 });

    const promise = rankTrackingTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(insertInto).toHaveBeenCalledWith("metrics");
    expect(recordUsage).toHaveBeenCalledWith("dataforseo", 0.05 + 0.02 + 0.1);
    expect(result).toEqual({ metricsWritten: 1, keywordsProcessed: 1, keywordsFailed: 0, costUsd: 0.17 });
    
    // Grab the actual inserted rows argument
    const insertedRows = valuesMetrics.mock.calls[0][0];
    expect(insertedRows[0].value).toBe("2");
  });

  it("not-ranked path: returns domains but no match, writes finding instead of metric", async () => {
    const { ctx, isSerpTaskReady, getSerpResult } = setupMocks();
    
    isSerpTaskReady.mockResolvedValueOnce({ data: true, costUsd: 0.01 });

    const sampleSerpResult: SerpResult[] = [
      { domain: "other.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "url1", description: "d1" },
    ];
    getSerpResult.mockResolvedValue({ data: sampleSerpResult, costUsd: 0.1 });

    const promise = rankTrackingTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({ metricsWritten: 0, keywordsProcessed: 1, keywordsFailed: 0, costUsd: 0.16 });
    expect(syncSerpFindings).toHaveBeenCalledWith(ctx, "rank-tracking", "run-1", [{ keyword: "seo" }], [], 1);
  });

  it("timeout path: task never ready, skips keyword and logs warning", async () => {
    const { ctx, isSerpTaskReady, getSerpResult, logger, recordUsage, insertInto } = setupMocks();
    
    isSerpTaskReady.mockResolvedValue({ data: false, costUsd: 0.01 });

    const promise = rankTrackingTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(getSerpResult).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("task not ready for keyword"), expect.any(Object));
    expect(insertInto).not.toHaveBeenCalled(); // No metrics written
    expect(recordUsage).toHaveBeenCalledWith("dataforseo", 0.17);
    expect(result).toEqual({ metricsWritten: 0, keywordsProcessed: 0, keywordsFailed: 1, costUsd: 0.17 });
    // Nothing could be checked: the helper must be told, so a visible finding is raised.
    expect(syncSerpFindings).toHaveBeenCalledWith(ctx, "rank-tracking", "run-1", [], [{ keyword: "seo", reason: "SERP task not ready after 60s" }], 0);
  });

  it("multiple keywords: one timeouts, one succeeds", async () => {
    const { ctx, postSerpTask, isSerpTaskReady, getSerpResult, valuesMetrics } = setupMocks();
    
    postSerpTask
      .mockResolvedValueOnce({ data: "task-1", costUsd: 0.05 }) // keyword1
      .mockResolvedValueOnce({ data: "task-2", costUsd: 0.05 }); // keyword2
      
    isSerpTaskReady.mockImplementation((taskId: string) => {
      if (taskId === "task-1") {
        return Promise.resolve({ data: false, costUsd: 0.01 }); // always false for task-1
      }
      return Promise.resolve({ data: true, costUsd: 0.01 }); // ready immediately for task-2
    });

    getSerpResult.mockResolvedValue({
      data: [{ domain: "mysite.com", rankAbsolute: 3, rankGroup: 1, title: "1", url: "1", description: "1" }],
      costUsd: 0.1
    });

    const promise = rankTrackingTask.steps[0]!.run(ctx as never, {
      keywords: ["timeout-kw", "success-kw"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    // keyword 1 costs: 0.05 (post) + 12*0.01 (isReady) = 0.17
    // keyword 2 costs: 0.05 (post) + 1*0.01 (isReady) + 0.1 (getResult) = 0.16
    // total: 0.33
    expect(result.metricsWritten).toBe(1);
    expect(result.costUsd).toBeCloseTo(0.33);

    const insertedRows = valuesMetrics.mock.calls[0][0];
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0].dimensions).toEqual(JSON.stringify({ keyword: "success-kw" }));
    expect(insertedRows[0].value).toBe("3");
  });
});
