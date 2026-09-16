import { describe, it, expect, vi, beforeEach } from "vitest";
import { altTextGenerationTask } from "./index.js";
import type { StepContext, LlmClient } from "../types.js";

function createMockDb() {
  const execute = vi.fn().mockResolvedValue([]);
  const select = vi.fn().mockReturnThis();
  const where = vi.fn().mockReturnThis();
  const insertInto = vi.fn().mockReturnThis();
  const values = vi.fn().mockReturnThis();

  const mockBuilder = { select, where, execute, insertInto, values };
  select.mockReturnValue(mockBuilder);
  where.mockReturnValue(mockBuilder);
  insertInto.mockReturnValue(mockBuilder);
  values.mockReturnValue(mockBuilder);

  return {
    selectFrom: vi.fn().mockReturnValue(mockBuilder),
    insertInto: vi.fn().mockReturnValue(mockBuilder),
    values,
    execute,
    select,
    where,
  };
}

describe("altTextGenerationTask", () => {
  let ctx: StepContext;

  beforeEach(() => {
    ctx = {
      tenantId: "t1",
      db: createMockDb() as any,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {
        llm: {
          draftWithLintGate: vi.fn(),
          describeImage: vi.fn().mockResolvedValue({ content: "Generated alt text." }),
        } as LlmClient,
      },
    };
  });

  describe("gather step", () => {
    it("returns skipped=true if no unresolved findings", async () => {
      (ctx.db as any).execute = vi.fn().mockResolvedValue([]);

      const step = altTextGenerationTask.steps[0];
      const result = await step.run(ctx, { runId: "r1" });

      expect(result.skipped).toBe(true);
      expect(result.images).toEqual([]);
    });

    it("resolves relative src paths against entity_url and skips unparseable ones", async () => {
      // Create a specific mock just for this test
      ctx.db.selectFrom = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue([
          { id: "1", entity_url: "https://example.com/page1", detail: { src: "/images/test.jpg" } },
          { id: "2", entity_url: "https://example.com/page1", detail: { src: "data:image/png;base64,iVBORw0K" } },
          { id: "3", entity_url: "https://example.com/page2", detail: JSON.stringify({ src: "../test2.png" }) },
        ])
      });

      const step = altTextGenerationTask.steps[0];
      const result = await step.run(ctx, { runId: "r1" });

      expect(result.skipped).toBe(false);
      expect(result.images).toEqual([
        { entityUrl: "https://example.com/page1", resolvedUrl: "https://example.com/images/test.jpg" },
        { entityUrl: "https://example.com/page2", resolvedUrl: "https://example.com/test2.png" },
      ]);
      expect(ctx.logger.warn).toHaveBeenCalledWith("alt-text-generation: failed to resolve image URL", expect.any(Object));
    });
  });

  describe("draft step", () => {
    it("skips immediately if input.skipped is true", async () => {
      const step = altTextGenerationTask.steps[1];
      const result = await step.run(ctx, { skipped: true, images: [], runId: "r1" });
      expect(result.written).toBe(0);
      expect(ctx.clients.llm!.describeImage).not.toHaveBeenCalled();
    });

    it("throws if LLM client is missing and draft is actually needed", async () => {
      ctx.clients.llm = undefined;
      const step = altTextGenerationTask.steps[1];

      await expect(step.run(ctx, { skipped: false, images: [{ entityUrl: "u", resolvedUrl: "u2" }], runId: "r1" }))
        .rejects.toThrow("alt-text-generation: llm client is not configured on ctx.clients.llm");
    });

    it("generates alt text and inserts artifacts, continuing on failure", async () => {
      ctx.clients.llm!.describeImage = vi.fn()
        .mockResolvedValueOnce({ content: "First image alt." })
        .mockRejectedValueOnce(new Error("LLM failure"))
        .mockResolvedValueOnce({ content: "Third image alt." });

      const step = altTextGenerationTask.steps[1];
      const result = await step.run(ctx, {
        skipped: false,
        runId: "r1",
        images: [
          { entityUrl: "https://example.com/1", resolvedUrl: "https://example.com/1.jpg" },
          { entityUrl: "https://example.com/2", resolvedUrl: "https://example.com/2.jpg" },
          { entityUrl: "https://example.com/3", resolvedUrl: "https://example.com/3.jpg" },
        ],
      });

      expect(result.written).toBe(2);
      expect(ctx.logger.warn).toHaveBeenCalledWith("alt-text-generation: failed to generate alt text for image", expect.objectContaining({
        resolvedUrl: "https://example.com/2.jpg"
      }));

      // Check artifacts inserts
      expect((ctx.db as any).insertInto).toHaveBeenCalledWith("artifacts");
      expect((ctx.db as any).values).toHaveBeenCalledTimes(2);
      expect((ctx.db as any).values).toHaveBeenCalledWith(expect.objectContaining({
        tenant_id: "t1",
        run_id: "r1",
        kind: "image_alt_text",
        status: "pending_review",
        content: "First image alt.",
        storage_ref: expect.stringContaining("1.jpg"),
      }));
      expect((ctx.db as any).values).toHaveBeenCalledWith(expect.objectContaining({
        content: "Third image alt.",
        storage_ref: expect.stringContaining("3.jpg"),
      }));
    });
  });
});
