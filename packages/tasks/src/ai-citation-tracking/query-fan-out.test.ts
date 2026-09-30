import { describe, it, expect } from "vitest";
import { analyzeQueryFanOut, computeFanoutAnalysis, type FanoutBreakdownRow, type FanoutModelTotalRow } from "./query-fan-out.js";
import type { FullPromptRun } from "./helpers.js";

function makeRun(overrides: Partial<FullPromptRun> = {}): FullPromptRun {
  return {
    promptId: "best crm for startups",
    promptValue: "best crm for startups",
    brandMentioned: false,
    competitorsMentioned: [],
    webQueries: [],
    textContent: "",
    model: "chatgpt",
    ...overrides,
  };
}

describe("analyzeQueryFanOut", () => {
  it("returns an empty-but-valid analysis for runs with no web queries", () => {
    const result = analyzeQueryFanOut([makeRun()]);
    expect(result.totalQueries).toBe(0);
    expect(result.uniqueQueries).toBe(0);
    expect(result.topQueries).toEqual([]);
    // The model still ran (runs: 1) even though it produced no fan-out -
    // it stays in byModel with zeroed-out query counts, not filtered out.
    expect(result.byModel).toEqual([
      { model: "chatgpt", runs: 1, fanoutRuns: 0, totalQueries: 0, avgPerExecution: 0, topQueries: [] },
    ]);
  });

  it("excludes a query identical to the prompt (not a real expansion)", () => {
    const run = makeRun({ webQueries: ["best crm for startups", "top crm tools 2026"] });
    const result = analyzeQueryFanOut([run]);
    expect(result.totalQueries).toBe(1);
    expect(result.topQueries[0].query).toBe("top crm tools 2026");
  });

  it("excludes queries shorter than 3 characters and the unavailable sentinel", () => {
    const run = makeRun({ webQueries: ["ok", "unavailable", "crm pricing comparison"] });
    const result = analyzeQueryFanOut([run]);
    expect(result.totalQueries).toBe(1);
    expect(result.topQueries[0].query).toBe("crm pricing comparison");
  });

  it("aggregates duplicate queries across runs and computes brandMentionRate", () => {
    const runs = [
      makeRun({ webQueries: ["crm pricing comparison"], brandMentioned: true }),
      makeRun({ webQueries: ["crm pricing comparison"], brandMentioned: false }),
    ];
    const result = analyzeQueryFanOut(runs);
    expect(result.topQueries[0]).toEqual({
      query: "crm pricing comparison",
      count: 2,
      brandMentionRate: 50,
    });
  });

  it("computes per-model fan-out rates (runs vs fanout runs vs total queries)", () => {
    const runs = [
      makeRun({ model: "chatgpt", webQueries: ["query one", "query two"] }),
      makeRun({ model: "chatgpt", webQueries: [] }), // ran, but no fan-out
      makeRun({ model: "claude", webQueries: ["another query"] }),
    ];
    const result = analyzeQueryFanOut(runs);
    const chatgpt = result.byModel.find((m) => m.model === "chatgpt")!;
    expect(chatgpt.runs).toBe(2);
    expect(chatgpt.fanoutRuns).toBe(1);
    expect(chatgpt.totalQueries).toBe(2);
    expect(chatgpt.avgPerExecution).toBe(2);

    const claude = result.byModel.find((m) => m.model === "claude")!;
    expect(claude.runs).toBe(1);
    expect(claude.fanoutRuns).toBe(1);
    expect(claude.totalQueries).toBe(1);
  });

  it("computes per-prompt breakdown with distinct promptIds", () => {
    const runs = [
      makeRun({ promptId: "prompt A", promptValue: "prompt A", webQueries: ["a query one", "a query two"] }),
      makeRun({ promptId: "prompt B", promptValue: "prompt B", webQueries: ["b query one"] }),
    ];
    const result = analyzeQueryFanOut(runs);
    expect(result.byPrompt).toHaveLength(2);
    const promptA = result.byPrompt.find((p) => p.promptId === "prompt A")!;
    expect(promptA.totalQueries).toBe(2);
    expect(promptA.uniqueQueries).toBe(2);
    expect(promptA.runs).toBe(1);
  });

  it("tracks word changes: added (in query, not prompt), preserved (in both), dropped (in prompt, not query)", () => {
    const run = makeRun({
      promptValue: "best budget laptop",
      webQueries: ["cheap budget laptop deals"],
    });
    const result = analyzeQueryFanOut([run]);
    const addedWords = result.wordChanges.added.map((w) => w.word);
    const preservedWords = result.wordChanges.preserved.map((w) => w.word);
    const droppedWords = result.wordChanges.dropped.map((w) => w.word);
    expect(addedWords).toEqual(expect.arrayContaining(["cheap", "deals"]));
    expect(preservedWords).toEqual(expect.arrayContaining(["budget", "laptop"]));
    expect(droppedWords).toEqual(expect.arrayContaining(["best"]));
  });

  it("ranks topByPrompts and topByRuns by distinct-prompt reach vs raw run count", () => {
    const runs = [
      // "shared query": 3 runs, but spread across 3 distinct prompts - wins topByPrompts.
      makeRun({ promptId: "p1", promptValue: "p1", webQueries: ["shared query"] }),
      makeRun({ promptId: "p2", promptValue: "p2", webQueries: ["shared query"] }),
      makeRun({ promptId: "p3", promptValue: "p3", webQueries: ["shared query"] }),
      // "only in p1 many times": 4 runs, all from ONE prompt - fewer distinct
      // prompts than "shared query" (1 vs 3) but more total runs (4 vs 3) -
      // wins topByRuns instead.
      makeRun({ promptId: "p1", promptValue: "p1", webQueries: ["only in p1 many times"] }),
      makeRun({ promptId: "p1", promptValue: "p1", webQueries: ["only in p1 many times"] }),
      makeRun({ promptId: "p1", promptValue: "p1", webQueries: ["only in p1 many times"] }),
      makeRun({ promptId: "p1", promptValue: "p1", webQueries: ["only in p1 many times"] }),
    ];
    const result = analyzeQueryFanOut(runs);
    expect(result.topByPrompts[0].query).toBe("shared query");
    expect(result.topByPrompts[0].prompts).toBe(3);
    expect(result.topByRuns[0].query).toBe("only in p1 many times");
    expect(result.topByRuns[0].runs).toBe(4);
  });
});

describe("computeFanoutAnalysis (ported aggregator, direct row input)", () => {
  it("respects limit overrides for a single-prompt view", () => {
    const breakdown: FanoutBreakdownRow[] = Array.from({ length: 5 }, (_, i) => ({
      prompt_id: "p1",
      model: "chatgpt",
      query: `query variant ${i}`,
      count: 1,
      brand_mentions: 0,
    }));
    const modelTotals: FanoutModelTotalRow[] = [{ model: "chatgpt", runs: 1, fanout_runs: 1, total_queries: 5 }];
    const promptValueMap = new Map([["p1", "original prompt"]]);

    const capped = computeFanoutAnalysis(breakdown, modelTotals, promptValueMap, { limits: { topQueries: 2 } });
    expect(capped.topQueries).toHaveLength(2);

    const uncapped = computeFanoutAnalysis(breakdown, modelTotals, promptValueMap, { limits: { topQueries: 25 } });
    expect(uncapped.topQueries).toHaveLength(5);
  });

  it("computes coverageRate as a 0..1 ratio, not a percentage", () => {
    const breakdown: FanoutBreakdownRow[] = [
      { prompt_id: "p1", model: "chatgpt", query: "q1", count: 4, brand_mentions: 1 },
    ];
    const modelTotals: FanoutModelTotalRow[] = [{ model: "chatgpt", runs: 1, fanout_runs: 1, total_queries: 4 }];
    const result = computeFanoutAnalysis(breakdown, modelTotals, new Map([["p1", "prompt"]]));
    expect(result.coverageRate).toBe(0.25);
  });
});
