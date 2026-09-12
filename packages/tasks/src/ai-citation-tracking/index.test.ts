import { describe, it, expect, vi } from "vitest";
import { aiCitationTrackingTask, toMetricsRows } from "./index.js";
import type { BrandAnalytics, StepContext } from "../types.js";
import { Kysely } from "kysely";

const mockAnalytics: BrandAnalytics = {
  brandId: "b-123",
  brandName: "Acme",
  range: { start: "2026-08-12T00:00:00Z", end: "2026-09-12T00:00:00Z" },
  visibility: { current: 0.8, series: [] },
  shareOfVoice: { brand: 0.3, entries: [], series: [] },
  models: [
    { model: "gpt-4", label: "GPT-4", runs: 10, brandMentions: 8, visibility: 0.8, citations: 2 },
    { model: "claude-3", label: "Claude 3", runs: 5, brandMentions: 0, visibility: 0.0, citations: 0 },
    { model: "broken", label: "Broken", runs: 0, brandMentions: 0, visibility: null, citations: 0 }
  ],
  totals: { runs: 15, prompts: 5, citations: 2, uniqueDomains: 1, uniqueUrls: 1 }
};

describe("ai-citation-tracking", () => {
  describe("toMetricsRows", () => {
    it("maps BrandAnalytics correctly and skips nulls", () => {
      const rows = toMetricsRows(mockAnalytics, { tenantId: "t-1", taskId: "ai-citation-tracking", runId: "r-1" });
      
      expect(rows).toHaveLength(4); // visibility, share of voice, gpt-4, claude-3 (but NOT broken model with null visibility)
      
      const visibilityRow = rows.find((r) => r.metric_key === "ai_citation_visibility");
      expect(visibilityRow).toBeDefined();
      expect(visibilityRow?.value).toBe(0.8);
      expect(visibilityRow?.period_date).toBe("2026-09-12");
      expect(visibilityRow?.dimensions_hash).toBe("none");

      const sovRow = rows.find((r) => r.metric_key === "ai_citation_share_of_voice");
      expect(sovRow).toBeDefined();
      expect(sovRow?.value).toBe(0.3);

      const gptRow = rows.find((r) => r.metric_key === "ai_citation_visibility_by_model" && r.dimensions.model === "gpt-4");
      expect(gptRow).toBeDefined();
      expect(gptRow?.value).toBe(0.8);
      expect(gptRow?.dimensions_hash).toBe("gpt-4");
      
      const claudeRow = rows.find((r) => r.metric_key === "ai_citation_visibility_by_model" && r.dimensions.model === "claude-3");
      expect(claudeRow).toBeDefined();
      expect(claudeRow?.value).toBe(0);

      const brokenRow = rows.find((r) => r.metric_key === "ai_citation_visibility_by_model" && r.dimensions.model === "broken");
      expect(brokenRow).toBeUndefined(); // skipped
    });

    it("skips top-level metrics if they are null", () => {
      const emptyAnalytics: BrandAnalytics = {
        ...mockAnalytics,
        visibility: { current: null, series: [] },
        shareOfVoice: { brand: null, entries: [], series: [] },
        models: []
      };

      const rows = toMetricsRows(emptyAnalytics, { tenantId: "t-1", taskId: "ai-citation-tracking", runId: "r-1" });
      expect(rows).toHaveLength(0);
    });
  });

  describe("task module", () => {
    const step = aiCitationTrackingTask.steps[0];

    it("throws an error if client is missing", async () => {
      const ctx = {
        clients: {}, // Missing elmo
      } as unknown as StepContext;

      await expect(step.run(ctx, { brandId: "b-123", runId: "r-1" })).rejects.toThrow("Client 'elmo' is not configured on ctx.clients");
    });

    it("fetches and writes metrics rows", async () => {
      const getBrandAnalyticsMock = vi.fn().mockResolvedValue(mockAnalytics);
      
      const executeMock = vi.fn().mockResolvedValue(undefined);
      const doUpdateSetMock = vi.fn().mockReturnValue({ execute: executeMock });
      const columnsMock = vi.fn().mockReturnValue({ doUpdateSet: doUpdateSetMock });
      const onConflictMock = vi.fn().mockImplementation((fn) => {
        return fn({ columns: columnsMock, ref: vi.fn() });
      });
      const valuesMock = vi.fn().mockReturnValue({ onConflict: onConflictMock });
      const insertIntoMock = vi.fn().mockReturnValue({ values: valuesMock });

      const ctx = {
        tenantId: "t-1",
        clients: {
          elmo: { getBrandAnalytics: getBrandAnalyticsMock }
        },
        logger: { info: vi.fn(), warn: vi.fn() },
        db: {
          insertInto: insertIntoMock
        } as unknown as Kysely<any>
      } as unknown as StepContext;

      const result = await step.run(ctx, { brandId: "b-123", runId: "r-1" });

      expect(getBrandAnalyticsMock).toHaveBeenCalledWith("b-123");
      expect(result).toEqual({ written: 4 });
      
      expect(insertIntoMock).toHaveBeenCalledWith("metrics");
      expect(valuesMock).toHaveBeenCalled();
      
      const insertedValues = valuesMock.mock.calls[0][0];
      expect(insertedValues).toHaveLength(4);
      expect(typeof insertedValues[0].dimensions).toBe("string");
      expect(typeof insertedValues[0].value).toBe("string");
    });
  });
});
