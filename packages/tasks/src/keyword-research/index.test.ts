import { describe, it, expect, vi } from "vitest";
import { keywordResearchTask, toMetricsRows, toFindingsRows } from "./index.js";
import type { KeywordVolume } from "../types.js";

const sampleKeywordData: KeywordVolume[] = [
  { keyword: "seo tools", searchVolume: 1500, competition: "LOW", cpc: 2.5 },
  { keyword: "marketing strategy", searchVolume: 500, competition: "HIGH", cpc: 10.0 },
];

describe("toMetricsRows (pure)", () => {
  it("produces exactly 1 metric row per keyword", () => {
    const out = toMetricsRows(sampleKeywordData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    expect(out).toHaveLength(sampleKeywordData.length);
    expect(out[0]!.metric_key).toBe("keyword_search_volume");
  });

  it("extracts values correctly", () => {
    const out = toMetricsRows(sampleKeywordData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    expect(out[0]!.value).toBe("1500");
    expect(out[0]!.dimensions).toEqual(JSON.stringify({ keyword: "seo tools", competition: "LOW", cpc: 2.5 }));
  });

  it("gives every keyword its own dimensions_hash, not a shared constant", () => {
    // Regression test: dimensions_hash was hardcoded to the literal "none"
    // for every row - since metric_key/period_date are also identical
    // across a batch, that collapsed every keyword in one fetch onto the
    // same ON CONFLICT target, which Postgres rejects outright the moment
    // more than one target keyword is configured ("ON CONFLICT DO UPDATE
    // command cannot affect row a second time").
    const out = toMetricsRows(sampleKeywordData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    const hashes = out.map((r) => r.dimensions_hash);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(out[0]!.dimensions_hash).toBe("seo tools");
    expect(out[1]!.dimensions_hash).toBe("marketing strategy");
  });

  it("stamps every row with the given tenant/task/run", () => {
    const out = toMetricsRows(sampleKeywordData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    for (const row of out) {
      expect(row.tenant_id).toBe("t1");
      expect(row.task_id).toBe("keyword-research");
      expect(row.run_id).toBe("r1");
    }
  });

  it("returns an empty array for an empty input", () => {
    expect(toMetricsRows([], { tenantId: "t1", taskId: "keyword-research", runId: "r1" })).toEqual([]);
  });
});

describe("toFindingsRows (pure)", () => {
  it("writes finding row only for opportunity keywords (searchVolume >= 1000 and competition == LOW)", () => {
    const out = toFindingsRows(sampleKeywordData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    expect(out).toHaveLength(1);
    expect(out[0]!.finding_type).toBe("keyword_opportunity");
    expect(out[0]!.detail).toEqual(JSON.stringify({
      keyword: "seo tools",
      searchVolume: 1500,
      competition: "LOW",
      cpc: 2.5,
    }));
  });

  it("returns an empty array if there are no opportunity keywords", () => {
    const noOppData: KeywordVolume[] = [
      { keyword: "hard to rank", searchVolume: 5000, competition: "HIGH", cpc: 5.0 },
      { keyword: "no volume", searchVolume: 100, competition: "LOW", cpc: 0.5 },
    ];
    const out = toFindingsRows(noOppData, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    expect(out).toHaveLength(0);
  });
});

describe("keywordResearchTask.steps[0] (fetch)", () => {
  it("fetches data, records usage, and writes metrics and findings to DB", async () => {
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: sampleKeywordData, costUsd: 0.05 });
    const executeMetrics = vi.fn().mockResolvedValue(undefined);
    const executeFindings = vi.fn().mockResolvedValue(undefined);
    const onConflictArg = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn().mockReturnThis() };
    const valuesMetrics = vi.fn().mockReturnValue({
      onConflict: vi.fn((cb: (oc: typeof onConflictArg) => unknown) => {
        cb(onConflictArg);
        return { execute: executeMetrics };
      }),
    });
    const valuesFindings = vi.fn().mockReturnValue({
      execute: executeFindings,
    });
    const insertInto = vi.fn((table: string) => {
      if (table === "metrics") return { values: valuesMetrics };
      if (table === "findings") return { values: valuesFindings };
      throw new Error(`Unexpected table: ${table}`);
    });
    
    const db = { insertInto };
    const recordUsage = vi.fn().mockResolvedValue(undefined);
    
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: recordUsage },
      clients: { dataforseo: { fetchKeywordSearchVolume } as any },
    };

    const result = await keywordResearchTask.steps[0]!.run(ctx as never, {
      keywords: ["seo tools", "marketing strategy"],
      locationCode: 2840,
      languageCode: "en",
      runId: "run-1",
    });

    expect(fetchKeywordSearchVolume).toHaveBeenCalledWith(["seo tools", "marketing strategy"], 2840, "en");
    expect(recordUsage).toHaveBeenCalledWith("dataforseo", 0.05);
    expect(insertInto).toHaveBeenCalledWith("metrics");
    expect(onConflictArg.columns).toHaveBeenCalledWith([
      "tenant_id",
      "metric_key",
      "dimensions_hash",
      "period_date",
    ]);
    expect(executeMetrics).toHaveBeenCalled();
    expect(insertInto).toHaveBeenCalledWith("findings");
    expect(executeFindings).toHaveBeenCalled();
    
    expect(result).toEqual({ metricsWritten: 2, findingsWritten: 1, costUsd: 0.05 });
  });

  it("handles case where there are no findings correctly", async () => {
    const noOppData: KeywordVolume[] = [
      { keyword: "hard to rank", searchVolume: 5000, competition: "HIGH", cpc: 5.0 },
    ];
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: noOppData, costUsd: 0.01 });
    const executeMetrics = vi.fn().mockResolvedValue(undefined);
    const onConflictArg = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn().mockReturnThis() };
    const valuesMetrics = vi.fn().mockReturnValue({
      onConflict: vi.fn((cb: (oc: typeof onConflictArg) => unknown) => {
        cb(onConflictArg);
        return { execute: executeMetrics };
      }),
    });
    
    const insertInto = vi.fn((table: string) => {
      if (table === "metrics") return { values: valuesMetrics };
      return { values: vi.fn() };
    });
    
    const ctx = {
      tenantId: "t1",
      db: { insertInto } as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { dataforseo: { fetchKeywordSearchVolume } as any },
    };

    const result = await keywordResearchTask.steps[0]!.run(ctx as never, {
      keywords: ["hard to rank"],
      locationCode: 2840,
      languageCode: "en",
      runId: "run-1",
    });

    expect(insertInto).toHaveBeenCalledWith("metrics");
    expect(insertInto).not.toHaveBeenCalledWith("findings");
    expect(result).toEqual({ metricsWritten: 1, findingsWritten: 0, costUsd: 0.01 });
  });

  it("throws a clear error if no dataforseo client was configured", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };
    await expect(
      keywordResearchTask.steps[0]!.run(ctx as never, {
        keywords: ["seo tools"],
        locationCode: 2840,
        languageCode: "en",
        runId: "run-1",
      })
    ).rejects.toThrow(/dataforseo client is not configured/);
  });
});
