import { describe, it, expect, vi } from "vitest";
import { aiCitationTrackingTask } from "./index.js";
import { toFindingsRows } from "./helpers.js";
import type { StepContext } from "../types.js";


describe("ai-citation-tracking", () => {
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

      await expect(step.run(ctx, { platforms: ["chatgpt"], prompts: ["hello"], runId: "r-1" })).rejects.toThrow("Client 'cdpCapture' is not configured on ctx.clients");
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

      const result = await step.run(ctx, { platforms: ["chatgpt"], prompts: ["hello"], runId: "r-1" });

      expect(runMock).toHaveBeenCalledWith("chatgpt", "hello", { webSearch: true });
      expect(result.captures).toHaveLength(1);
      expect(result.captures[0].platform).toBe("chatgpt");
      expect(result.captures[0].prompt).toBe("hello");
      expect(result.captures[0].result.textContent).toBe("Success");
    });
  });
});
