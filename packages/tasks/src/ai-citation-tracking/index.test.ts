import { describe, it, expect, vi } from "vitest";
import { aiCitationTrackingTask } from "./index.js";
import { toFindingsRows, toVisibilityMetrics, findContentGaps, analyzeWebQueries, findDiscoveredCompetitors } from "./helpers.js";
import type { StepContext } from "../types.js";


describe("ai-citation-tracking", () => {
  describe("toVisibilityMetrics", () => {
    it("computes visibility, share of voice, and model breakdowns correctly", () => {
      const captures = [
        // 1. Brand citation match
        {
          platform: "chatgpt",
          prompt: "Who is the best?",
          result: {
            textContent: "Some generic text without name",
            citations: [{ url: "https://mysite.com/a", domain: "mysite.com", title: "My Site", citationIndex: 1 }],
            rawOutput: {}, webQueries: []
          }
        },
        // 2. Brand text match (no citation)
        {
          platform: "chatgpt",
          prompt: "What is my brand?",
          result: {
            textContent: "The best is definitely 3EO.ai!",
            citations: [],
            rawOutput: {}, webQueries: []
          }
        },
        // 3. Competitor citation match
        {
          platform: "claude",
          prompt: "Competitors?",
          result: {
            textContent: "They say comp1 is good.",
            citations: [{ url: "http://www.comp1.com", domain: "www.comp1.com", title: "Comp 1", citationIndex: 1 }],
            rawOutput: {}, webQueries: []
          }
        },
        // 4. Competitor text match only
        {
          platform: "claude",
          prompt: "Competitors text?",
          result: {
            textContent: "I prefer to use comp2 for everything.",
            citations: [],
            rawOutput: {}, webQueries: []
          }
        },
        // 5. Neither brand nor competitor
        {
          platform: "claude",
          prompt: "Random",
          result: {
            textContent: "Nothing interesting here.",
            citations: [{ url: "https://wikipedia.org", domain: "wikipedia.org", title: "Wiki", citationIndex: 1 }],
            rawOutput: {}, webQueries: []
          }
        },
        // 6. Error capture (should be ignored)
        {
          platform: "chatgpt",
          prompt: "Fail",
          error: "Failed to connect"
        }
      ];

      const fullRuns = [
        {
          promptId: "prompt1", promptValue: "prompt1",
          brandMentioned: false,
          competitorsMentioned: ["comp1"],
          webQueries: ["query1"],
          textContent: "", model: "chatgpt"
        },
        {
          promptId: "prompt1", promptValue: "prompt1",
          brandMentioned: false,
          competitorsMentioned: ["comp1", "comp2"],
          webQueries: ["query1"],
          textContent: "", model: "claude"
        },
        {
          promptId: "prompt2", promptValue: "prompt2",
          brandMentioned: true,
          competitorsMentioned: ["comp1"],
          webQueries: ["query2"],
          textContent: "", model: "chatgpt"
        }
      ];

      const metrics = toVisibilityMetrics(
        captures,
        "www.mysite.com", // Should match 'mysite.com'
        ["comp1.com"],
        ["comp2"],
        ["3eo", "3eo.ai"],
        { tenantId: "t-1", taskId: "t", runId: "r", periodDate: "2024-01-01" }
      );

      // We expect:
      // Total successful captures: 5
      // Brand mentions: 2 (1 from citation, 1 from text)
      // Competitor mentions: 2 (1 from citation, 1 from text match of 'comp2')
      // Visibility = 2 / 5 = 0.4
      // SOV = 2 / (2 + 2) = 0.5
      // chatgpt total: 2, chatgpt brand mentions: 2 => chatgpt visibility: 1.0
      // claude total: 2, claude brand mentions: 0 => claude visibility: 0.0

      const findMetric = (key: string, model?: string) =>
        metrics.find(m => m.metric_key === key && (model ? m.dimensions_hash === model : true));

      const visibility = findMetric("ai_citation_visibility");
      expect(visibility).toBeDefined();
      expect(visibility!.value).toBe(0.4);

      const sov = findMetric("ai_citation_share_of_voice");
      expect(sov).toBeDefined();
      expect(sov!.value).toBeCloseTo(0.5);

      const chatgptVis = findMetric("ai_citation_visibility_by_model", "chatgpt");
      expect(chatgptVis).toBeDefined();
      expect(chatgptVis!.value).toBe(1.0);

      const claudeVis = findMetric("ai_citation_visibility_by_model", "claude");
      expect(claudeVis).toBeDefined();
      // Claude has 3 runs, 0 brand mentions
      expect(claudeVis!.value).toBe(0.0);

      const metricsWithLoc = toVisibilityMetrics(
        captures,
        "www.mysite.com",
        ["comp1.com"],
        ["comp2"],
        ["3eo"],
        { tenantId: "t-1", taskId: "t", runId: "r", periodDate: "2024-01-01", locationCode: 2840 }
      );
      const locVisibility = metricsWithLoc.find(m => m.metric_key === "ai_citation_visibility");
      expect(locVisibility!.dimensions).toEqual({ location: 2840 });
      expect(locVisibility!.dimensions_hash).toBe("loc:2840");
      const locModelVis = metricsWithLoc.find(m => m.metric_key === "ai_citation_visibility_by_model");
      expect(locModelVis!.dimensions).toHaveProperty("location", 2840);
      expect(locModelVis!.dimensions_hash).toContain("loc:2840|");

      const gaps = findContentGaps(fullRuns);
      expect(gaps).toHaveLength(1);
      expect(gaps[0].promptId).toBe("prompt1");
      expect(gaps[0].competitorCount).toBe(2);

      const wq = analyzeWebQueries(fullRuns);
      expect(wq).toHaveLength(2);
      const q1 = wq.find(q => q.query === "query1");
      expect(q1!.count).toBe(2);
      expect(q1!.brandMentionRate).toBe(0);

      const q2 = wq.find(q => q.query === "query2");
      expect(q2!.brandMentionRate).toBe(100);

      // Discovered Competitors tests
      const runsWithCitations = [
        {
          promptId: "1", promptValue: "1", brandMentioned: false, competitorsMentioned: [], webQueries: [], textContent: "", model: "",
          rawCitations: [{ domain: "unknown1.com" }, { domain: "unknown2.com" }]
        },
        {
          promptId: "2", promptValue: "2", brandMentioned: false, competitorsMentioned: [], webQueries: [], textContent: "", model: "",
          rawCitations: [{ domain: "unknown1.com" }, { domain: "comp1.com" }]
        }
      ];

      const dc = findDiscoveredCompetitors(runsWithCitations, "mysite.com", ["comp1.com"]);
      expect(dc).toHaveLength(1);
      expect(dc[0].domain).toBe("unknown1.com");
      expect(dc[0].count).toBe(2);
    });
  });
  describe("toFindingsRows", () => {
    it("maps errors and successes correctly", async () => {
      const dbMock = {
        insertInto: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            returning: vi.fn().mockReturnValue({
              executeTakeFirstOrThrow: vi.fn().mockResolvedValue({ id: "artifact-1" })
            })
          })
        })
      };

      const rows = await toFindingsRows([
        { platform: "chatgpt", prompt: "Hello", result: { textContent: "Hi", rawOutput: {}, webQueries: [], citations: [] } },
        { platform: "claude", prompt: "Hi", error: "Failed to connect" }
      ], { tenantId: "t-1", taskId: "ai-citation-tracking", runId: "r-1", db: dbMock as any });
      
      expect(rows).toHaveLength(2);

      expect(rows[0].finding_type).toBe("ai_citation");
      expect(rows[0].detail.platform).toBe("chatgpt");
      expect(rows[0].detail.prompt).toBe("Hello");
      expect(rows[0].detail.textContent).toBe("Hi");

      expect(rows[1].finding_type).toBe("ai_citation_error");
      expect(rows[1].detail.platform).toBe("claude");
      expect(rows[1].detail.prompt).toBe("Hi");
      expect(rows[1].detail.error).toBe("Failed to connect");
    });
  });

  describe("task module", () => {
    const step = aiCitationTrackingTask.steps[0];

    const input = (platforms: string[], prompts = ["hello"]) => ({ platforms, prompts, siteDomain: "site.com", competitorDomains: [], competitorNames: [], brandNames: [], runId: "r-1" });

    it("throws a clear error if no capture path is configured", async () => {
      const ctx = {
        clients: {},
      } as unknown as StepContext;

      await expect(step.run(ctx, input(["chatgpt"]))).rejects.toThrow("no capture path is configured");
    });

    it("prefers aiCapture, records the API cost once, and reports platforms nothing can serve instead of failing per prompt", async () => {
      const run = vi.fn().mockResolvedValue({ textContent: "ok", citations: [], webQueries: [], rawOutput: {}, costUsd: 0.02 });
      const record = vi.fn();
      const warn = vi.fn();
      const ctx = {
        tenantId: "t-1",
        usage: { record },
        clients: { aiCapture: { supports: (p: string) => p !== "grok", run }, cdpCapture: { run: vi.fn() } },
        logger: { info: vi.fn(), warn },
      } as unknown as StepContext;

      const result = await step.run(ctx, input(["chatgpt", "claude", "grok"], ["p one here", "p two here"]));

      expect(run).toHaveBeenCalledTimes(4); // 2 platforms x 2 prompts, nothing for grok
      expect(result.skippedPlatforms).toEqual(["grok"]);
      expect(result.captures).toHaveLength(4);
      expect(result.costUsd).toBeCloseTo(0.08);
      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith("dataforseo", expect.closeTo(0.08));
      expect(warn).toHaveBeenCalled();
    });

    it("fails the step when none of the tracked platforms can be captured, rather than succeeding with nothing", async () => {
      const ctx = {
        usage: { record: vi.fn() },
        clients: { aiCapture: { supports: () => false, run: vi.fn() } },
        logger: { info: vi.fn(), warn: vi.fn() },
      } as unknown as StepContext;
      await expect(step.run(ctx, input(["copilot", "grok"]))).rejects.toThrow(/none of the tracked platforms \(copilot, grok\)/);
    });

    it("records a failed capture as an error entry (visible later as a finding), not as silence", async () => {
      const ctx = {
        usage: { record: vi.fn() },
        clients: { aiCapture: { supports: () => true, run: vi.fn().mockRejectedValue(new Error("DataForSEO task failed (40501)")) } },
        logger: { info: vi.fn(), warn: vi.fn() },
      } as unknown as StepContext;
      const result = await step.run(ctx, input(["chatgpt"]));
      expect(result.captures[0]).toMatchObject({ platform: "chatgpt", error: "DataForSEO task failed (40501)" });
    });

    it("fetches via cdpCapture", async () => {
      const runMock = vi.fn().mockResolvedValue({ textContent: "Success" });
      
      const ctx = {
        tenantId: "t-1",
        clients: {
          cdpCapture: { run: runMock }
        },
        logger: { info: vi.fn(), warn: vi.fn() },
      } as unknown as StepContext;

      const result = await step.run(ctx, { platforms: ["chatgpt"], prompts: ["hello"], siteDomain: "site.com", competitorDomains: [], competitorNames: [], brandNames: [], runId: "r-1" });

      expect(runMock).toHaveBeenCalledWith("chatgpt", "hello", { webSearch: true });
      expect(result.captures).toHaveLength(1);
      expect(result.captures[0].platform).toBe("chatgpt");
      expect(result.captures[0].prompt).toBe("hello");
      expect(result.captures[0].result.textContent).toBe("Success");
    });
  });

  describe("task module rollup", () => {
    const rollupStep = aiCitationTrackingTask.steps[2];

    it("fetches default_location_code, calls llm draft, and emits discovered competitor findings", async () => {
      const executeMock = vi.fn();
      const executeFindingsMock = vi.fn();

      const insertMock = {
        values: vi.fn().mockReturnThis(),
        onConflict: vi.fn().mockReturnThis(),
        execute: executeMock
      };

      const insertFindingsMock = {
        values: vi.fn().mockReturnValue({ execute: executeFindingsMock })
      };

      const dbMock = {
        selectFrom: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              executeTakeFirst: vi.fn().mockResolvedValue({ default_location_code: 2840 })
            })
          })
        }),
        insertInto: vi.fn((table) => {
          if (table === "metrics") return insertMock;
          if (table === "findings") return insertFindingsMock;
        })
      };

      const llmMock = {
        draftWithLintGate: vi.fn().mockResolvedValue({ lintPassed: true, content: "Great brief." })
      };

      const usageMock = { record: vi.fn() };

      const ctx = {
        tenantId: "t-1",
        db: dbMock as any,
        usage: usageMock,
        clients: { llm: llmMock },
        logger: { info: vi.fn(), warn: vi.fn() },
      } as unknown as StepContext;

      const captures = [
        {
          platform: "chatgpt",
          prompt: "What is the best seo tool?",
          result: {
            textContent: "comp1 is okay",
            citations: [{ domain: "comp1.com" }, { domain: "unlisted.com" }],
            webQueries: []
          }
        },
        {
          platform: "claude",
          prompt: "What is the best seo tool?",
          result: {
            textContent: "unlisted is cool",
            citations: [{ domain: "unlisted.com" }],
            webQueries: []
          }
        }
      ];

      const res = await rollupStep.run(ctx, {
        captures,
        siteDomain: "mysite.com",
        competitorDomains: ["comp1.com"],
        competitorNames: ["comp1"],
        brandNames: ["mysite"],
        runId: "r-1"
      });

      expect(res.written).toBeGreaterThan(0);
      expect(executeMock).toHaveBeenCalled();

      // Unlisted competitor & LLM content gaps should generate findings
      expect(executeFindingsMock).toHaveBeenCalled();
      const findingsCalls = insertFindingsMock.values.mock.calls;
      expect(findingsCalls.length).toBeGreaterThan(0);

      // LLM Draft should have been called for content gaps
      expect(llmMock.draftWithLintGate).toHaveBeenCalled();
      expect(usageMock.record).toHaveBeenCalledWith("llm", 0.005);
    });
  });
});
