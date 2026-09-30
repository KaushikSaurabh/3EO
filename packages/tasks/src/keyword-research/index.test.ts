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

  it("skips keywords with a null searchVolume instead of writing the literal string \"null\" into a NUMERIC column", () => {
    const withNull: KeywordVolume[] = [
      { keyword: "has volume", searchVolume: 1200, competition: "LOW", cpc: 1.0 },
      { keyword: "no volume data", searchVolume: null, competition: "LOW", cpc: 0 },
    ];
    const out = toMetricsRows(withNull, { tenantId: "t1", taskId: "keyword-research", runId: "r1" });
    expect(out).toHaveLength(1);
    expect(out[0]!.dimensions_hash).toBe("has volume");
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

// Builds a fake db supporting: insertInto("metrics")...onConflict...execute,
// insertInto("findings")...returning("id")...executeTakeFirstOrThrow,
// selectFrom("findings")...executeTakeFirst (stateful: findingByKeyword
// controls whether the SELECT-then-upsert branch finds an existing open
// finding for a given keyword), and updateTable("findings")...execute /
// executeTakeFirst (both the per-row upsert-update and the trailing
// resolve-unmatched query).
function buildFakeDb(opts: {
  findingByKeyword?: Record<string, { id: string }>;
  resolvedCount?: bigint;
} = {}) {
  const executeMetrics = vi.fn().mockResolvedValue(undefined);
  const onConflictArg = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn().mockReturnThis() };
  const valuesMetrics = vi.fn().mockReturnValue({
    onConflict: vi.fn((cb: (oc: typeof onConflictArg) => unknown) => {
      cb(onConflictArg);
      return { execute: executeMetrics };
    }),
  });

  let insertedIdCounter = 0;
  const insertedFindingRows: any[] = [];
  const valuesFindings = vi.fn((row: any) => ({
    returning: vi.fn().mockReturnThis(),
    executeTakeFirstOrThrow: vi.fn().mockImplementation(async () => {
      insertedFindingRows.push(row);
      return { id: `new-${insertedIdCounter++}` };
    }),
  }));

  const updatedFindingIds: string[] = [];
  const updateExecute = vi.fn().mockResolvedValue(undefined);
  const resolveExecuteTakeFirst = vi.fn().mockResolvedValue({ numUpdatedRows: opts.resolvedCount ?? 0n });
  let lastKeywordSelected: string | undefined;

  const updateTable = vi.fn((table: string) => {
    if (table !== "findings") throw new Error(`Unexpected table: ${table}`);
    const chain = {
      set: vi.fn((patch: any) => {
        const isResolve = "resolved_at" in patch;
        return {
          where: vi.fn().mockReturnThis(),
          execute: isResolve ? undefined : vi.fn().mockImplementation(async () => {
            updatedFindingIds.push("updated");
            return updateExecute();
          }),
          executeTakeFirst: isResolve ? resolveExecuteTakeFirst : undefined,
        };
      }),
    };
    return chain;
  });

  const selectFrom = vi.fn((table: string) => {
    if (table !== "findings") throw new Error(`Unexpected table: ${table}`);
    const builder: any = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn((...args: any[]) => {
        // The detail->>'keyword' predicate is a sql`` tag object as the
        // first arg in that call - real Kysely, not something we can
        // string-match - so instead we track it via the finding-specific
        // where("finding_type", ...) / equality calls is impractical here;
        // simplest reliable signal: capture the literal keyword value from
        // whichever where() call passes a plain string not matching a known
        // column name (tenant_id/task_id/finding_type all get fixed values).
        const [col, , val] = args;
        if (typeof col === "string" && ["tenant_id", "task_id", "finding_type"].includes(col)) {
          return builder;
        }
        if (typeof val === "string") lastKeywordSelected = val;
        return builder;
      }),
      executeTakeFirst: vi.fn().mockImplementation(async () => {
        const match = lastKeywordSelected ? opts.findingByKeyword?.[lastKeywordSelected] : undefined;
        return match;
      }),
    };
    return builder;
  });

  const insertInto = vi.fn((table: string) => {
    if (table === "metrics") return { values: valuesMetrics };
    if (table === "findings") return { values: valuesFindings };
    throw new Error(`Unexpected table: ${table}`);
  });

  return { insertInto, selectFrom, updateTable, executeMetrics, onConflictArg, insertedFindingRows, updatedFindingIds, resolveExecuteTakeFirst };
}

describe("keywordResearchTask.steps[0] (fetch)", () => {
  it("fetches data, records usage, and writes metrics and inserts a new finding (first time seen)", async () => {
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: sampleKeywordData, costUsd: 0.05 });
    const db = buildFakeDb(); // no existing findings -> insert path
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
    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(db.onConflictArg.columns).toHaveBeenCalledWith([
      "tenant_id",
      "metric_key",
      "dimensions_hash",
      "period_date",
    ]);
    expect(db.executeMetrics).toHaveBeenCalled();
    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(db.insertedFindingRows).toHaveLength(1);
    expect(db.insertedFindingRows[0].finding_type).toBe("keyword_opportunity");

    expect(result).toEqual({ metricsWritten: 2, findingsWritten: 1, costUsd: 0.05 });
  });

  it("updates the existing open finding instead of inserting a duplicate when the same keyword recurs", async () => {
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: sampleKeywordData, costUsd: 0.05 });
    const db = buildFakeDb({ findingByKeyword: { "seo tools": { id: "existing-1" } } });

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { dataforseo: { fetchKeywordSearchVolume } as any },
    };

    const result = await keywordResearchTask.steps[0]!.run(ctx as never, {
      keywords: ["seo tools", "marketing strategy"],
      locationCode: 2840,
      languageCode: "en",
      runId: "run-1",
    });

    expect(db.insertedFindingRows).toHaveLength(0);
    expect(db.updatedFindingIds).toHaveLength(1);
    expect(result.findingsWritten).toBe(1);
  });

  it("handles case where there are no findings correctly and still runs the resolve pass", async () => {
    const noOppData: KeywordVolume[] = [
      { keyword: "hard to rank", searchVolume: 5000, competition: "HIGH", cpc: 5.0 },
    ];
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: noOppData, costUsd: 0.01 });
    const db = buildFakeDb({ resolvedCount: 1n });

    const ctx = {
      tenantId: "t1",
      db: db as never,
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

    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(db.insertedFindingRows).toHaveLength(0);
    // Resolve pass runs even with zero new findings - a keyword that no
    // longer qualifies must have its old finding closed out.
    expect(db.resolveExecuteTakeFirst).toHaveBeenCalled();
    expect(result).toEqual({ metricsWritten: 1, findingsWritten: 0, costUsd: 0.01 });
  });

  it("skips a null searchVolume when writing the numeric metric row instead of writing the literal string \"null\"", async () => {
    const dataWithNull: KeywordVolume[] = [
      { keyword: "seo tools", searchVolume: 1500, competition: "LOW", cpc: 2.5 },
      { keyword: "obscure long tail term", searchVolume: null, competition: "LOW", cpc: 0 },
    ];
    const fetchKeywordSearchVolume = vi.fn().mockResolvedValue({ data: dataWithNull, costUsd: 0.02 });
    const db = buildFakeDb();

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { dataforseo: { fetchKeywordSearchVolume } as any },
    };

    const result = await keywordResearchTask.steps[0]!.run(ctx as never, {
      keywords: ["seo tools", "obscure long tail term"],
      locationCode: 2840,
      languageCode: "en",
      runId: "run-1",
    });

    // Only the non-null keyword produces a metric row.
    expect(result.metricsWritten).toBe(1);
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
