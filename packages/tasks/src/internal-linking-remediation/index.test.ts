import { describe, it, expect, vi, beforeEach } from "vitest";
import { internalLinkingRemediationTask } from "./index.js";
import type { StepContext } from "../types.js";

const mockDb = {
  selectFrom: vi.fn(),
  insertInto: vi.fn(),
};

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

const mockUsage = {
  record: vi.fn(),
};

function createMockSelect(rows: any[]) {
  return {
    where: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue(rows),
  };
}

describe("internalLinkingRemediationTask", () => {
  let ctx: StepContext;

  beforeEach(() => {
    vi.clearAllMocks();
    ctx = {
      tenantId: "tenant-1",
      db: mockDb as any,
      logger: mockLogger as any,
      usage: mockUsage as any,
      clients: {},
    };
  });

  describe("step: gather", () => {
    const gatherStep = internalLinkingRemediationTask.steps.find((s) => s.name === "gather")!;

    it("returns skipped: true if no unresolved findings exist", async () => {
      mockDb.selectFrom.mockReturnValue(createMockSelect([]));

      const result = await gatherStep.run(ctx, { runId: "run-1" });

      expect(result).toEqual({ skipped: true });
      expect(mockLogger.info).toHaveBeenCalledWith("internal-linking-remediation: no unresolved internal-linking findings found");
    });

    it("composes prompt with correct details for broken and unreachable links", async () => {
      const dbRows = [
        {
          id: "1",
          entity_url: "https://example.com/page-1",
          finding_type: "broken_internal_link",
          severity: "error",
          detail: JSON.stringify({ links: [{ targetUrl: "https://example.com/broken", statusCode: 404 }] })
        },
        {
          id: "2",
          entity_url: "https://example.com/page-1",
          finding_type: "unreachable_internal_link",
          severity: "warning",
          detail: JSON.stringify({ links: [{ targetUrl: "https://example.com/unreachable" }] })
        }
      ];

      mockDb.selectFrom.mockReturnValue(createMockSelect(dbRows));

      const result = await gatherStep.run(ctx, { runId: "run-1" });

      expect(result.skipped).toBe(false);
      expect(result.runId).toBe("run-1");
      expect(result.promptBase).toContain("https://example.com/page-1");
      expect(result.promptBase).toContain("broken_internal_link");
      expect(result.promptBase).toContain("404");
      expect(result.promptBase).toContain("https://example.com/broken");
      expect(result.promptBase).toContain("unreachable_internal_link");
      expect(result.promptBase).toContain("https://example.com/unreachable");
    });
  });

  describe("step: draft", () => {
    const draftStep = internalLinkingRemediationTask.steps.find((s) => s.name === "draft")!;

    it("skips drafting entirely if gather step reported skipped", async () => {
      const result = await draftStep.run(ctx, { skipped: true });
      expect(result).toEqual({ skipped: true });
      expect(mockDb.insertInto).not.toHaveBeenCalled();
    });

    it("throws error if llm client is missing on non-skipped path", async () => {
      await expect(draftStep.run(ctx, { skipped: false, runId: "run-1", promptBase: "test" }))
        .rejects
        .toThrow("internal-linking-remediation: llm client is not configured on ctx.clients.llm");
    });

    it("writes a pending_review artifact if lintPassed is true", async () => {
      ctx.clients.llm = {
        draftWithLintGate: vi.fn().mockResolvedValue({
          content: "Drafted remediation",
          attempts: 1,
          lintPassed: true,
          lintOutput: ""
        })
      };

      // Mock buildStyleContext finding no previous examples
      mockDb.selectFrom.mockReturnValue(createMockSelect([]));
      
      const insertExecute = vi.fn().mockResolvedValue({});
      mockDb.insertInto.mockReturnValue({
        values: vi.fn().mockReturnValue({
          execute: insertExecute
        })
      });

      const result = await draftStep.run(ctx, { skipped: false, runId: "run-1", promptBase: "test" });
      
      expect(result).toEqual({ written: 1 });
      expect(mockDb.insertInto).toHaveBeenCalledWith("artifacts");
      expect(insertExecute).toHaveBeenCalled();
      
      const valuesMock = (mockDb.insertInto as any)().values;
      expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({
        tenant_id: "tenant-1",
        run_id: "run-1",
        kind: "internal_linking_remediation",
        status: "pending_review",
        content: "Drafted remediation",
        attempt_count: 1
      }));
    });

    it("writes a lint_failed artifact if lintPassed is false", async () => {
      ctx.clients.llm = {
        draftWithLintGate: vi.fn().mockResolvedValue({
          content: "Drafted remediation with errors",
          attempts: 2,
          lintPassed: false,
          lintOutput: "[!] Some error"
        })
      };

      // Mock buildStyleContext finding no previous examples
      mockDb.selectFrom.mockReturnValue(createMockSelect([]));
      
      const insertExecute = vi.fn().mockResolvedValue({});
      mockDb.insertInto.mockReturnValue({
        values: vi.fn().mockReturnValue({
          execute: insertExecute
        })
      });

      const result = await draftStep.run(ctx, { skipped: false, runId: "run-1", promptBase: "test" });
      
      expect(result).toEqual({ written: 1 });
      
      const valuesMock = (mockDb.insertInto as any)().values;
      expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({
        status: "lint_failed",
        attempt_count: 2,
        lint_output: "[!] Some error"
      }));
    });
  });
});
