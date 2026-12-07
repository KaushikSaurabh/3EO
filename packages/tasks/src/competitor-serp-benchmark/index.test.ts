import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { competitorSerpBenchmarkTask } from "./index.js";
import type { SerpResult } from "../types.js";
import { syncSerpFindings } from "../serp-findings.js";

// Findings sync is covered against real Postgres in serp-findings.integration.test.ts.
vi.mock("../serp-findings.js", () => ({ syncSerpFindings: vi.fn().mockResolvedValue(undefined) }));

describe("competitorSerpBenchmarkTask.steps[0]", () => {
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

  it("happy path: ranks own and competitor domains correctly and computes share of voice", async () => {
    const { ctx, isSerpTaskReady, getSerpResult, insertInto, recordUsage, valuesMetrics } = setupMocks();

    isSerpTaskReady
      .mockResolvedValueOnce({ data: false, costUsd: 0.01 })
      .mockResolvedValueOnce({ data: true, costUsd: 0.01 });

    const sampleSerpResult: SerpResult[] = [
      { domain: "other.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "url1", description: "d1" },
      { domain: "mysite.com", rankAbsolute: 2, rankGroup: 2, title: "2", url: "url2", description: "d2" },
      { domain: "comp1.com", rankAbsolute: 3, rankGroup: 3, title: "3", url: "url3", description: "d3" },
      { domain: "mysite.com", rankAbsolute: 4, rankGroup: 4, title: "4", url: "url4", description: "d4" },
      // comp2.com is not ranked
      // The rest to make up top 10...
    ];
    getSerpResult.mockResolvedValue({ data: sampleSerpResult, costUsd: 0.1 });

    const promise = competitorSerpBenchmarkTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      competitorDomains: ["comp1.com", "comp2.com"],
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(insertInto).toHaveBeenCalledWith("metrics");
    expect(recordUsage).toHaveBeenCalledWith("dataforseo", 0.05 + 0.02 + 0.1);

    // metricsWritten:
    // serp_rank_position rows: 1 keyword * 3 domains = 3 rows
    // serp_share_of_voice rows: 3 domains = 3 rows
    // Total: 6 rows
    expect(result).toEqual({ metricsWritten: 5, keywordsProcessed: 1, keywordsFailed: 0, costUsd: 0.17 });

    // Grab the actual inserted rows argument
    const insertedRows = valuesMetrics.mock.calls[0][0];

    // serp_rank_position checks
    const rankRows = insertedRows.filter((r: any) => r.metric_key === "serp_rank_position");
    expect(rankRows).toHaveLength(2);

    const mysiteRank = rankRows.find((r: any) => JSON.parse(r.dimensions).domain === "mysite.com");
    expect(mysiteRank.value).toBe("2");
    expect(JSON.parse(mysiteRank.dimensions).isOwnSite).toBe(true);

    const comp1Rank = rankRows.find((r: any) => JSON.parse(r.dimensions).domain === "comp1.com");
    expect(comp1Rank.value).toBe("3");
    expect(JSON.parse(comp1Rank.dimensions).isOwnSite).toBe(false);

    expect(syncSerpFindings).toHaveBeenCalledWith(ctx, "competitor-serp-benchmark", "run-1", [{ keyword: "seo", domain: "comp2.com" }], [], 1);

    // serp_share_of_voice checks
    const sovRows = insertedRows.filter((r: any) => r.metric_key === "serp_share_of_voice");
    expect(sovRows).toHaveLength(3);

    const mysiteSov = sovRows.find((r: any) => JSON.parse(r.dimensions).domain === "mysite.com");
    // mysite.com appeared twice in top 10 (at rank 2 and 4), total possible slots = 10 (1 kw * 10)
    expect(mysiteSov.value).toBe("0.2");

    const comp1Sov = sovRows.find((r: any) => JSON.parse(r.dimensions).domain === "comp1.com");
    // comp1.com appeared once (at rank 3)
    expect(comp1Sov.value).toBe("0.1");

    const comp2Sov = sovRows.find((r: any) => JSON.parse(r.dimensions).domain === "comp2.com");
    // comp2.com didn't appear
    expect(comp2Sov.value).toBe("0");
  });

  it("not-ranked path: returns domains but no match, writes finding and 0 share of voice", async () => {
    const { ctx, isSerpTaskReady, getSerpResult, valuesMetrics } = setupMocks();

    isSerpTaskReady.mockResolvedValueOnce({ data: true, costUsd: 0.01 });

    const sampleSerpResult: SerpResult[] = [
      { domain: "other.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "url1", description: "d1" },
    ];
    getSerpResult.mockResolvedValue({ data: sampleSerpResult, costUsd: 0.1 });

    const promise = competitorSerpBenchmarkTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      competitorDomains: ["comp1.com"],
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({ metricsWritten: 2, keywordsProcessed: 1, keywordsFailed: 0, costUsd: 0.16 });
    const insertedRows = valuesMetrics.mock.calls[0][0];

    for (const row of insertedRows) {
      expect(row.metric_key).not.toBe("serp_rank_position");
      if (row.metric_key === "serp_share_of_voice") {
        expect(row.value).toBe("0");
      }
    }

    expect(syncSerpFindings).toHaveBeenCalledWith(ctx, "competitor-serp-benchmark", "run-1",
      [{ keyword: "seo", domain: "mysite.com" }, { keyword: "seo", domain: "comp1.com" }], [], 1);
  });

  it("timeout path: task never ready, skips keyword and logs warning", async () => {
    const { ctx, isSerpTaskReady, getSerpResult, logger, recordUsage, insertInto } = setupMocks();

    isSerpTaskReady.mockResolvedValue({ data: false, costUsd: 0.01 });

    const promise = competitorSerpBenchmarkTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      competitorDomains: [],
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(getSerpResult).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("task not ready for keyword"), expect.any(Object));
    expect(insertInto).not.toHaveBeenCalled(); // No metrics written
    expect(recordUsage).toHaveBeenCalledWith("dataforseo", 0.17);
    expect(result).toEqual({ metricsWritten: 0, keywordsProcessed: 0, keywordsFailed: 1, costUsd: 0.17 });
    expect(syncSerpFindings).toHaveBeenCalledWith(ctx, "competitor-serp-benchmark", "run-1", [], [{ keyword: "seo", reason: "SERP task not ready after 60s" }], 0);
  });

  it("multiple keywords: computes share of voice correctly across all keywords", async () => {
    const { ctx, postSerpTask, isSerpTaskReady, getSerpResult, valuesMetrics } = setupMocks();

    postSerpTask
      .mockResolvedValueOnce({ data: "task-1", costUsd: 0.05 }) // keyword1
      .mockResolvedValueOnce({ data: "task-2", costUsd: 0.05 }); // keyword2

    isSerpTaskReady.mockImplementation((_taskId: string) => {
      return Promise.resolve({ data: true, costUsd: 0.01 });
    });

    getSerpResult.mockImplementation((taskId: string) => {
      if (taskId === "task-1") {
        return Promise.resolve({
          data: [
            { domain: "mysite.com", rankAbsolute: 3, rankGroup: 1, title: "1", url: "1", description: "1" },
            { domain: "comp1.com", rankAbsolute: 11, rankGroup: 1, title: "1", url: "1", description: "1" } // not in top 10
          ],
          costUsd: 0.1
        });
      } else {
        return Promise.resolve({
          data: [
            { domain: "comp1.com", rankAbsolute: 1, rankGroup: 1, title: "1", url: "1", description: "1" } // in top 10
          ],
          costUsd: 0.1
        });
      }
    });

    const promise = competitorSerpBenchmarkTask.steps[0]!.run(ctx as never, {
      keywords: ["kw1", "kw2"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      competitorDomains: ["comp1.com"],
      runId: "run-1",
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    // keyword 1 costs: 0.05 + 0.01 + 0.1 = 0.16
    // keyword 2 costs: 0.05 + 0.01 + 0.1 = 0.16
    // total: 0.32
    expect(result.metricsWritten).toBe(5); // task-1 has mysite and comp1 (2 ranks), task-2 has comp1 (1 rank). total 3 ranks + 2 sov rows
    expect(result.costUsd).toBeCloseTo(0.32);

    const insertedRows = valuesMetrics.mock.calls[0][0];

    const sovRows = insertedRows.filter((r: any) => r.metric_key === "serp_share_of_voice");

    const mysiteSov = sovRows.find((r: any) => JSON.parse(r.dimensions).domain === "mysite.com");
    // 1 appearance in top 10 out of 20 possible slots (2 keywords * 10)
    expect(mysiteSov.value).toBe("0.05");

    const comp1Sov = sovRows.find((r: any) => JSON.parse(r.dimensions).domain === "comp1.com");
    // 1 appearance in top 10 out of 20 possible slots (the rank 11 doesn't count)
    expect(comp1Sov.value).toBe("0.05");
  });

  it("throws if dataforseo client is missing", async () => {
    const { ctx } = setupMocks();
    ctx.clients.dataforseo = undefined;

    const promise = competitorSerpBenchmarkTask.steps[0]!.run(ctx as never, {
      keywords: ["seo"],
      locationCode: 2840,
      languageCode: "en",
      siteDomain: "mysite.com",
      competitorDomains: ["comp1.com"],
      runId: "run-1",
    });

    await expect(promise).rejects.toThrow("competitor-serp-benchmark: dataforseo client is not configured");
  });
});
