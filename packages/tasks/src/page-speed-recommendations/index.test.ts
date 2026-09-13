import { describe, it, expect, vi, beforeEach } from "vitest";
import { pageSpeedRecommendationsTask } from "./index.js";
import type { StepContext, LlmClient } from "../types.js";

describe("pageSpeedRecommendationsTask", () => {
  const tenantId = "00000000-0000-0000-0000-000000000000";
  const runId = "11111111-1111-1111-1111-111111111111";

  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const mockUsage = {
    record: vi.fn(),
  };

  let mockDb: any;
  let ctx: StepContext;

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      executeTakeFirst: vi.fn(),
      execute: vi.fn(),
      insertInto: vi.fn().mockReturnThis(),
      values: vi.fn().mockReturnThis(),
    };

    ctx = {
      tenantId,
      db: mockDb,
      logger: mockLogger,
      usage: mockUsage,
      clients: {},
    };
  });

  describe("gather step", () => {
    it("returns needsRemediation: false when all metrics are good", async () => {
      // Mock db to return good metrics
      mockDb.executeTakeFirst.mockImplementation(async () => {
        // Return a good value for whatever metric is asked
        // LCP: 2000 (good <= 2500)
        // CLS: 0.05 (good <= 0.1)
        // INP: 100 (good <= 200)
        // Performance Score: 95 (good >= 90)
        // Let's just return a generic good value that passes all conditions
        // Wait, different keys have different conditions. We can mock differently based on context,
        // or just return 95 for Performance Score and 0 for others.
        // Actually, just having it return a value isn't enough, we need to know WHICH metric.
        return { value: 50 }; // 50 is poor for performance score, bad for CLS...
      });
      
      // Let's just use a more sophisticated mock for executeTakeFirst
      mockDb.where = vi.fn((column, _op, value) => {
        const chain = mockDb;
        if (column === 'metric_key') {
          chain.__currentMetricKey = value;
        }
        return chain;
      });
      
      mockDb.executeTakeFirst = vi.fn().mockImplementation(async () => {
        const key = mockDb.__currentMetricKey;
        if (key === 'psi_performance_score') return { value: 95 };
        if (key === 'psi_lcp') return { value: 1000 };
        if (key === 'psi_cls') return { value: 0.05 };
        if (key === 'psi_inp') return { value: 100 };
        return undefined;
      });

      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "gather")!;
      const result = await step.run(ctx, { runId });

      expect(result.needsRemediation).toBe(false);
      expect(result.strategyResults).toEqual([]);
      expect(mockLogger.info).toHaveBeenCalledWith(
        "page-speed-recommendations: all CWV metrics are good across all strategies, skipping draft"
      );
    });

    it("returns needsRemediation: true when some metrics are poor or needs-improvement", async () => {
      mockDb.where = vi.fn((column, _op, value) => {
        const chain = mockDb;
        if (column === 'metric_key') chain.__currentMetricKey = value;
        if (typeof column !== 'string') chain.__currentStrategy = value; // for the sql template string
        return chain;
      });
      
      mockDb.executeTakeFirst = vi.fn().mockImplementation(async () => {
        const key = mockDb.__currentMetricKey;
        const strategy = mockDb.__currentStrategy;
        
        if (strategy === 'mobile' && key === 'psi_lcp') return { value: 3000 }; // needs-improvement
        if (strategy === 'desktop' && key === 'psi_performance_score') return { value: 45 }; // poor
        
        // Everything else good
        if (key === 'psi_performance_score') return { value: 95 };
        if (key === 'psi_lcp') return { value: 1000 };
        if (key === 'psi_cls') return { value: 0.05 };
        if (key === 'psi_inp') return { value: 100 };
        return undefined;
      });

      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "gather")!;
      const result = await step.run(ctx, { runId });

      expect(result.needsRemediation).toBe(true);
      expect(result.strategyResults.length).toBeGreaterThan(0);
      expect(mockLogger.info).toHaveBeenCalledWith("page-speed-recommendations: found metrics needing remediation");
    });
    
    it("handles missing metrics for a strategy gracefully", async () => {
      mockDb.where = vi.fn((column, _op, value) => {
        const chain = mockDb;
        if (column === 'metric_key') chain.__currentMetricKey = value;
        if (typeof column !== 'string') chain.__currentStrategy = value;
        return chain;
      });
      
      mockDb.executeTakeFirst = vi.fn().mockImplementation(async () => {
        const key = mockDb.__currentMetricKey;
        const strategy = mockDb.__currentStrategy;
        
        // Mobile has no metrics
        if (strategy === 'mobile') return undefined;
        
        // Desktop has some
        if (strategy === 'desktop' && key === 'psi_performance_score') return { value: 80 }; // needs-improvement
        
        return undefined;
      });

      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "gather")!;
      const result = await step.run(ctx, { runId });

      expect(result.needsRemediation).toBe(true);
      expect(result.strategyResults.length).toBe(1);
      expect(result.strategyResults[0].strategy).toBe('desktop');
    });
  });

  describe("draft step", () => {
    it("throws if llm is missing and needsRemediation is true", async () => {
      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "draft")!;
      
      await expect(
        step.run(ctx, {
          needsRemediation: true,
          strategyResults: [{ strategy: 'mobile', metrics: [{ key: 'psi_lcp', value: 3000, status: 'needs-improvement' }] }],
          runId
        })
      ).rejects.toThrow("page-speed-recommendations: llm client is not configured on ctx.clients.llm");
    });

    it("returns early if needsRemediation is false", async () => {
      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "draft")!;
      
      const result = await step.run(ctx, {
        needsRemediation: false,
        strategyResults: [],
        runId
      });
      
      expect(result.written).toBe(0);
      // No llm error because it exits early
    });

    it("drafts and writes artifact correctly when remediation needed", async () => {
      const mockLlm: LlmClient = {
        draftWithLintGate: vi.fn().mockResolvedValue({
          content: "Do this to fix your LCP...",
          attempts: 1,
          lintPassed: true,
          lintOutput: null,
        }),
      };
      
      ctx.clients.llm = mockLlm;
      
      mockDb.execute = vi.fn().mockResolvedValue([]); // for the artifact query in style context

      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "draft")!;
      
      const result = await step.run(ctx, {
        needsRemediation: true,
        strategyResults: [
          { 
            strategy: 'mobile', 
            metrics: [
              { key: 'psi_lcp', value: 3500, status: 'needs-improvement' },
              { key: 'psi_cls', value: 0.05, status: 'good' } // Should be filtered out of prompt
            ] 
          }
        ],
        runId
      });

      expect(result.written).toBe(1);
      expect(mockLlm.draftWithLintGate).toHaveBeenCalled();
      
      const callArgs = (mockLlm.draftWithLintGate as any).mock.calls[0][0];
      expect(callArgs).toContain("psi_lcp: 3500 (needs-improvement)");
      expect(callArgs).not.toContain("psi_cls");
      
      expect(mockDb.insertInto).toHaveBeenCalledWith("artifacts");
      expect(mockDb.values).toHaveBeenCalledWith(expect.objectContaining({
        kind: "page_speed_recommendations",
        status: "pending_review",
        content: "Do this to fix your LCP...",
      }));
    });
    
    it("sets status to lint_failed when linting fails", async () => {
      const mockLlm: LlmClient = {
        draftWithLintGate: vi.fn().mockResolvedValue({
          content: "Bad response",
          attempts: 3,
          lintPassed: false,
          lintOutput: "Banned vocab used",
        }),
      };
      
      ctx.clients.llm = mockLlm;
      mockDb.execute = vi.fn().mockResolvedValue([]);

      const step = pageSpeedRecommendationsTask.steps.find((s) => s.name === "draft")!;
      
      await step.run(ctx, {
        needsRemediation: true,
        strategyResults: [
          { strategy: 'mobile', metrics: [{ key: 'psi_cls', value: 0.3, status: 'poor' }] }
        ],
        runId
      });

      expect(mockDb.values).toHaveBeenCalledWith(expect.objectContaining({
        status: "lint_failed",
        lint_output: "Banned vocab used",
        attempt_count: 3
      }));
    });
  });
});
