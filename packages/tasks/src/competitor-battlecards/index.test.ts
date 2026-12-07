import { describe, it, expect, vi } from "vitest";
import { competitorBattlecardsTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("competitor-battlecards", () => {
  const gatherStep = competitorBattlecardsTask.steps[0]!;
  const draftStep = competitorBattlecardsTask.steps[1]!;

  describe("gather step", () => {
    it("gracefully exits if no competitors are configured", async () => {
      const logger = { info: vi.fn() };
      const ctx = { logger } as unknown as StepContext;

      const result = await gatherStep.run(ctx, {
        runId: "run-1",
        brandNames: ["Acme"],
        competitorDomains: [],
        competitorNames: [],
        siteDomain: "acme.com"
      });

      expect(logger.info).toHaveBeenCalledWith("competitor-battlecards: no competitor domains configured, skipping");
      expect(result).toEqual({ runId: "run-1", brandNames: ["Acme"], competitors: [] });
    });

    it("gathers competitors and tries to fetch share of voice", async () => {
      const logger = { info: vi.fn() };
      const sharedExecuteTakeFirst = vi.fn()
        .mockResolvedValueOnce({ value: 15.5 })
        .mockResolvedValueOnce({ value: 20.0 })
        .mockResolvedValueOnce({ value: 35.0 });

      const ctx = {
        logger,
        tenantId: "tenant-1",
        db: {
          selectFrom: vi.fn().mockReturnThis()
             .mockImplementation(() => ({
               select: vi.fn().mockReturnThis(),
               where: vi.fn().mockReturnThis(),
               orderBy: vi.fn().mockReturnThis(),
               limit: vi.fn().mockReturnThis(),
               executeTakeFirst: sharedExecuteTakeFirst
             }))
        }
      } as unknown as StepContext;

      const result = await gatherStep.run(ctx, {
        runId: "run-1",
        brandNames: ["Acme"],
        competitorDomains: ["comp1.com", "comp2.com"],
        competitorNames: ["Comp 1", "Comp 2"],
        siteDomain: "acme.com"
      });

      expect(logger.info).toHaveBeenCalledWith("competitor-battlecards: gathered competitors", { count: 2 });

      expect(result.brandData).toEqual({
         domain: "brand",
         name: "Acme",
         shareOfVoice: 35.0
      });

      expect(result.competitors).toEqual([
         { domain: "comp1.com", name: "Comp 1", shareOfVoice: 15.5 },
         { domain: "comp2.com", name: "Comp 2", shareOfVoice: 20.0 }
      ]);
    });
  });

  describe("draft step", () => {
    it("skips drafting if no competitors", async () => {
      const result = await draftStep.run({} as any, {
        runId: "run-1",
        brandNames: ["Acme"],
        brandData: { domain: "brand", name: "Acme" },
        competitors: []
      });
      expect(result).toEqual({ written: 0 });
    });

    it("throws if llm client is not configured", async () => {
      const ctx = { clients: {} } as unknown as StepContext;
      await expect(draftStep.run(ctx, {
        runId: "run-1",
        brandNames: ["Acme"],
        brandData: { domain: "brand", name: "Acme" },
        competitors: [{ domain: "comp1.com", name: "Comp 1" }]
      })).rejects.toThrow("competitor-battlecards: llm client is not configured on ctx.clients.llm");
    });

    it("drafts comparison and inserts an artifact", async () => {
      const draftWithLintGate = vi.fn().mockResolvedValue({
        content: "Here is the comparison...",
        lintPassed: true,
        attempts: 1,
        lintOutput: "Looking good"
      });
      const insertExecute = vi.fn().mockResolvedValue({});

      const logger = { info: vi.fn() };
      const ctx = {
        logger,
        tenantId: "tenant-1",
        clients: {
          llm: { draftWithLintGate }
        },
        db: {
          selectFrom: vi.fn().mockReturnThis()
             .mockImplementation(() => ({
               select: vi.fn().mockReturnThis(),
               where: vi.fn().mockReturnThis(),
               orderBy: vi.fn().mockReturnThis(),
               limit: vi.fn().mockReturnThis(),
               execute: vi.fn().mockResolvedValue([]),
               executeTakeFirst: vi.fn().mockResolvedValue(undefined)
             })),
          insertInto: vi.fn().mockReturnThis()
             .mockImplementation(() => ({
                values: vi.fn().mockReturnThis()
                  .mockImplementation(() => ({
                     execute: insertExecute
                  }))
             }))
        }
      } as unknown as StepContext;

      const result = await draftStep.run(ctx, {
        runId: "run-1",
        brandNames: ["Acme"],
        brandData: { domain: "brand", name: "Acme", shareOfVoice: 30 },
        competitors: [
          { domain: "comp1.com", name: "Comp 1", shareOfVoice: 15 }
        ]
      });

      expect(draftWithLintGate).toHaveBeenCalled();
      const prompt = draftWithLintGate.mock.calls[0][0];
      expect(prompt).toContain("Brand: Acme");
      expect(prompt).toContain("Brand AI Share of Voice: 30%");
      expect(prompt).toContain("- Comp 1 (comp1.com)");
      expect(prompt).toContain("AI Share of Voice: 15%");

      expect(insertExecute).toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledWith("competitor-battlecards: completed drafting", { status: "pending_review" });
      expect(result).toEqual({ written: 1 });
    });

    it("forbids invented specifics about competitors, and marks any the model states anyway before storing", async () => {
      const draftWithLintGate = vi.fn().mockResolvedValue({
        content: "Rival raised 40 million dollars in 2024. Rival is a well known brand.",
        lintPassed: true, attempts: 1, lintOutput: "ok",
      });
      const stored: Array<Record<string, unknown>> = [];
      const chain = { select: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(), orderBy: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue([]), executeTakeFirst: vi.fn().mockResolvedValue(undefined) };
      const ctx = {
        logger: { info: vi.fn() }, tenantId: "tenant-1", clients: { llm: { draftWithLintGate } },
        db: {
          selectFrom: vi.fn().mockImplementation(() => chain),
          insertInto: vi.fn().mockImplementation(() => ({ values: (v: Record<string, unknown>) => { stored.push(v); return { execute: vi.fn().mockResolvedValue({}) }; } })),
        },
      } as unknown as StepContext;

      await draftStep.run(ctx, { runId: "run-1", brandNames: ["Acme"], competitors: [{ domain: "comp1.com", name: "Comp 1" }] });

      const prompt = draftWithLintGate.mock.calls[0][0] as string;
      for (const required of ["no web access", "State no figures, dates, prices", "Never put a source in brackets or parentheses", "[CHECK]", "[SOURCE NEEDED"]) expect(prompt).toContain(required);
      expect(prompt).not.toContain("general industry knowledge");
      expect(stored[0]!.content).toBe("Rival raised 40 million dollars in 2024. [CHECK] Rival is a well known brand.");
      expect(stored[0]!.lint_output).toContain("Automatic fact check: 1 sentence with a figure, date or citation was marked [CHECK]");
    });
  });
});
