import { describe, expect, it, vi } from "vitest";
import {
  calculateFindingsScore,
  calculateTrendsScore,
  calculateFreshnessScore,
  healthScoreTask,
} from "./index.js";
import type { StepContext } from "../types.js";

describe("health-score logic", () => {
  it("calculates findings score correctly", () => {
    // 0 deductions
    expect(calculateFindingsScore([])).toBe(100);

    // CRITICAL: -20, HIGH: -10, INFO: -0.5
    expect(calculateFindingsScore([
      { severity: "critical" },
      { severity: "high" },
      { severity: "info" }
    ])).toBe(100 - 20 - 10 - 0.5);

    // Floor is 0
    const manyCriticals = Array(10).fill({ severity: "critical" });
    expect(calculateFindingsScore(manyCriticals)).toBe(0);
  });

  it("calculates trends score correctly", () => {
    // No trends
    expect(calculateTrendsScore(0, 0)).toBe(100);

    // All improved
    expect(calculateTrendsScore(5, 0)).toBe(100);

    // Half improved
    expect(calculateTrendsScore(3, 3)).toBe(50);

    // All declined
    expect(calculateTrendsScore(0, 5)).toBe(0);
  });

  it("calculates freshness score correctly", () => {
    // No tasks = 0
    expect(calculateFreshnessScore([])).toBe(0);

    const now = Date.now();
    const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000);
    const fortyDaysAgo = new Date(now - 40 * 24 * 60 * 60 * 1000);

    // One task, perfectly fresh
    expect(calculateFreshnessScore([{ last_success_at: new Date() }])).toBe(100);

    // One task, older but within decay limit
    const score10Days = calculateFreshnessScore([{ last_success_at: tenDaysAgo }]);
    expect(score10Days).toBeGreaterThan(50); // should be around 66.6
    expect(score10Days).toBeLessThan(100);

    // One task, past max limit
    expect(calculateFreshnessScore([{ last_success_at: fortyDaysAgo }])).toBe(0);

    // Missing
    expect(calculateFreshnessScore([{ last_success_at: null }])).toBe(0);
  });

  it("executes the steps and writes to db", async () => {
    const loggerMock = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let insertedMetrics: any[] = [];
    let updatedFindings: any = null;
    let insertedFindings: any[] = [];

    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      execute: vi.fn().mockImplementation(async () => {
        // mock return values based on table/query. We use a simplistic sequence or return same basic data.
        return [];
      }),
      insertInto: vi.fn().mockReturnThis(),
      values: vi.fn((vals) => {
        const chain = {
          onConflict: () => chain,
          columns: () => chain,
          doUpdateSet: () => chain,
          execute: async () => {
             if (vals.finding_type === "health_score_factors") {
                insertedFindings.push(vals);
             } else {
                insertedMetrics.push(vals);
             }
          }
        };
        return chain;
      }),
      updateTable: vi.fn().mockReturnThis(),
      set: vi.fn((vals) => {
        updatedFindings = vals;
        return {
          where: vi.fn().mockReturnThis(),
          execute: async () => {}
        };
      })
    } as any;

    const ctx = {
      tenantId: "t-1",
      db: mockDb,
      logger: loggerMock,
    } as unknown as StepContext;

    // We just test step 2 "store" directly since it doesn't need DB mocks as complex as step 1.
    const storeStep = healthScoreTask.steps[1]!;

    await storeStep.run(ctx, {
      runId: "r-1",
      periodEnd: "2026-09-30",
      scores: [
        { metricKey: "health_score_seo", score: 85 },
        { metricKey: "health_score_overall", score: 85 }
      ],
      factors: [
        { pillar: "SEO", findingsScore: 100, trendsScore: 100, freshnessScore: 100, overallScore: 85 }
      ]
    });

    expect(insertedMetrics.length).toBe(2);
    expect(insertedMetrics[0].metric_key).toBe("health_score_seo");
    expect(insertedMetrics[0].value).toBe("85");

    expect(insertedFindings.length).toBe(1);
    expect(insertedFindings[0].finding_type).toBe("health_score_factors");
    expect(insertedFindings[0].severity).toBe("info");

    expect(updatedFindings).toBeDefined();
  });
});
