import { describe, it, expect, vi, beforeEach } from "vitest";

const finder = vi.hoisted(() => vi.fn());
vi.mock("@3eo/integrations", async (orig) => ({ ...(await orig<typeof import("@3eo/integrations")>()), findTrustedSources: finder }));
import { competitorBattlecardsTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("competitor-battlecards", () => {
  beforeEach(() => { finder.mockReset(); finder.mockResolvedValue({ pages: [], tried: 0 }); });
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

    it("with no readable pages, forbids specifics and deletes any the model states anyway", async () => {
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
      for (const required of ["no web access", "State no figures, dates, prices", "Never put a source in brackets or parentheses"]) expect(prompt).toContain(required);
      expect(prompt).not.toContain("general industry knowledge");
      expect(stored[0]!.content).toBe("Rival is a well known brand.");
      expect(stored[0]!.lint_output).toContain("no pages could be read from these companies' sites");
      expect(stored[0]!.lint_output).toContain("1 sentence with unsupported figures or citations removed");
    });

    it("reads each competitor's own site, keeps only figures those pages back, and lists the sources", async () => {
      finder.mockImplementation(async ({ domains }: { domains: string[] }) => domains[0] === "comp1.com"
        ? { pages: [{ url: "https://comp1.com/pricing", text: "Compco pricing starts at 49 dollars per month for the starter plan with unlimited reports." }], tried: 1 }
        : { pages: [], tried: 0 });
      const draftWithLintGate = vi.fn().mockResolvedValue({
        content: "Compco starter pricing is 49 dollars per month on the starter plan [S1]. Compco has 5000 customers [S1]. Compco offers reports.",
        lintPassed: true, attempts: 1, lintOutput: "ok",
      });
      const stored: Array<Record<string, unknown>> = [];
      const chain = { select: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(), orderBy: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue([]), executeTakeFirst: vi.fn().mockResolvedValue(undefined) };
      const ctx = {
        logger: { info: vi.fn() }, tenantId: "tenant-1", clients: { llm: { draftWithLintGate } },
        db: { selectFrom: vi.fn().mockImplementation(() => chain), insertInto: vi.fn().mockImplementation(() => ({ values: (v: Record<string, unknown>) => { stored.push(v); return { execute: vi.fn().mockResolvedValue({}) }; } })) },
      } as unknown as StepContext;

      await draftStep.run(ctx, { runId: "run-1", brandNames: ["Acme"], siteDomain: "acme.com", competitors: [{ domain: "comp1.com", name: "Compco" }] });

      expect(finder).toHaveBeenCalledWith(expect.objectContaining({ domains: ["comp1.com"] }));
      expect(finder).toHaveBeenCalledWith(expect.objectContaining({ domains: ["acme.com"] }));
      expect(draftWithLintGate.mock.calls[0][0]).toContain("[S1] https://comp1.com/pricing");
      const content = stored[0]!.content as string;
      expect(content).toContain("49 dollars per month on the starter plan [1].");
      expect(content).not.toContain("5000");
      expect(content).toContain("Compco offers reports.");
      expect(content).toContain("1. https://comp1.com/pricing (read ");
    });
  });
});
