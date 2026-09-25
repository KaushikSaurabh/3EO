import { describe, it, expect, vi } from "vitest";
import { aiCitationTrackingTask } from "./index.js";
import { toFindingsRows, toVisibilityMetrics } from "./helpers.js";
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
        // 4. Neither brand nor competitor
        {
          platform: "claude",
          prompt: "Random",
          result: {
            textContent: "Nothing interesting here.",
            citations: [{ url: "https://wikipedia.org", domain: "wikipedia.org", title: "Wiki", citationIndex: 1 }],
            rawOutput: {}, webQueries: []
          }
        },
        // 5. Error capture (should be ignored)
        {
          platform: "chatgpt",
          prompt: "Fail",
          error: "Failed to connect"
        }
      ];

      const metrics = toVisibilityMetrics(
        captures,
        "www.mysite.com", // Should match 'mysite.com'
        ["comp1.com", "comp2.com"],
        ["3eo", "3eo.ai"],
        { tenantId: "t-1", taskId: "t", runId: "r", periodDate: "2024-01-01" }
      );

      // We expect:
      // Total successful captures: 4
      // Brand mentions: 2 (1 from citation, 1 from text)
      // Competitor mentions: 1 (from citation)
      // Visibility = 2 / 4 = 0.5
      // SOV = 2 / (2 + 1) = 2/3 = 0.666...
      // chatgpt total: 2, chatgpt brand mentions: 2 => chatgpt visibility: 1.0
      // claude total: 2, claude brand mentions: 0 => claude visibility: 0.0

      const findMetric = (key: string, model?: string) =>
        metrics.find(m => m.metric_key === key && (model ? m.dimensions_hash === model : true));

      const visibility = findMetric("ai_citation_visibility");
      expect(visibility).toBeDefined();
      expect(visibility!.value).toBe(0.5);

      const sov = findMetric("ai_citation_share_of_voice");
      expect(sov).toBeDefined();
      expect(sov!.value).toBeCloseTo(0.66666);

      const chatgptVis = findMetric("ai_citation_visibility_by_model", "chatgpt");
      expect(chatgptVis).toBeDefined();
      expect(chatgptVis!.value).toBe(1.0);

      const claudeVis = findMetric("ai_citation_visibility_by_model", "claude");
      expect(claudeVis).toBeDefined();
      expect(claudeVis!.value).toBe(0.0);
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

    it("throws an error if cdpCapture client is missing", async () => {
      const ctx = {
        clients: {},
      } as unknown as StepContext;

      await expect(step.run(ctx, { platforms: ["chatgpt"], prompts: ["hello"], siteDomain: "site.com", competitorDomains: [], brandNames: [], runId: "r-1" })).rejects.toThrow("Client 'cdpCapture' is not configured on ctx.clients");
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

      const result = await step.run(ctx, { platforms: ["chatgpt"], prompts: ["hello"], siteDomain: "site.com", competitorDomains: [], brandNames: [], runId: "r-1" });

      expect(runMock).toHaveBeenCalledWith("chatgpt", "hello", { webSearch: true });
      expect(result.captures).toHaveLength(1);
      expect(result.captures[0].platform).toBe("chatgpt");
      expect(result.captures[0].prompt).toBe("hello");
      expect(result.captures[0].result.textContent).toBe("Success");
    });
  });
});
