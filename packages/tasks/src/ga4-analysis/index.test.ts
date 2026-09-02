import { describe, it, expect, vi } from "vitest";
import { ga4AnalysisTask, toMetricsRows, normalizeGa4Date } from "./index.js";
import type { Ga4ReportRow } from "../types.js";

const sampleRows: Ga4ReportRow[] = [
  { date: "2026-09-01", sessions: 150, activeUsers: 120, conversions: 5, engagementRate: 0.65 },
  { date: "20260831", sessions: 140, activeUsers: 110, conversions: 3, engagementRate: 0.62 },
];

describe("normalizeGa4Date", () => {
  it("formats YYYYMMDD string to YYYY-MM-DD format", () => {
    expect(normalizeGa4Date("20260831")).toBe("2026-08-31");
  });

  it("leaves YYYY-MM-DD string as is", () => {
    expect(normalizeGa4Date("2026-09-01")).toBe("2026-09-01");
  });
});

describe("toMetricsRows (pure)", () => {
  it("produces 4 metric rows per GA4 row (ga4_sessions/ga4_active_users/ga4_conversions/ga4_engagement_rate)", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "ga4-analysis", runId: "r1" });
    expect(out).toHaveLength(sampleRows.length * 4);
  });

  it("normalizes and carries period_date through unchanged", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "ga4-analysis", runId: "r1" });
    expect(out.filter((r) => r.metric_key === "ga4_sessions").map((r) => r.period_date)).toEqual([
      "2026-09-01",
      "2026-08-31",
    ]);
  });

  it("stamps every row with tenantId, taskId, and runId", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "ga4-analysis", runId: "r1" });
    for (const row of out) {
      expect(row.tenant_id).toBe("t1");
      expect(row.task_id).toBe("ga4-analysis");
      expect(row.run_id).toBe("r1");
    }
  });

  it("returns empty array for empty row input", () => {
    expect(toMetricsRows([], { tenantId: "t1", taskId: "ga4-analysis", runId: "r1" })).toEqual([]);
  });
});

describe("ga4AnalysisTask.steps[0] (fetch)", () => {
  it("calls injected ga4 client with propertyId and date range", async () => {
    const fetchAnalytics = vi.fn().mockResolvedValue(sampleRows);
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { ga4: { fetchAnalytics } },
    };

    const result = await ga4AnalysisTask.steps[0]!.run(ctx as never, {
      propertyId: "123456789",
      runId: "run-1",
      periodDates: ["2026-09-01", "2026-08-31"],
    });

    expect(fetchAnalytics).toHaveBeenCalledWith("123456789", {
      startDate: "2026-08-31",
      endDate: "2026-09-01",
    });
    expect(result).toEqual({ rows: sampleRows, runId: "run-1" });
  });

  it("throws clear error if ctx.clients.ga4 is missing", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    await expect(
      ga4AnalysisTask.steps[0]!.run(ctx as never, {
        propertyId: "123456789",
        runId: "run-1",
        periodDates: ["2026-09-01"],
      })
    ).rejects.toThrow(/ga4 client is not configured/);
  });
});

describe("ga4AnalysisTask.steps[1] (write)", () => {
  it("upserts metrics on (tenant_id, metric_key, dimensions_hash, period_date)", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const onConflictArg = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn().mockReturnThis() };
    const values = vi.fn().mockReturnValue({
      onConflict: vi.fn((cb: (oc: typeof onConflictArg) => unknown) => {
        cb(onConflictArg);
        return { execute };
      }),
    });
    const db = { insertInto: vi.fn().mockReturnValue({ values }) };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await ga4AnalysisTask.steps[1]!.run(ctx as never, {
      rows: sampleRows,
      runId: "run-1",
    });

    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(onConflictArg.columns).toHaveBeenCalledWith([
      "tenant_id",
      "metric_key",
      "dimensions_hash",
      "period_date",
    ]);
    expect(execute).toHaveBeenCalled();
    expect(result).toEqual({ written: sampleRows.length * 4 });
  });

  it("writes nothing when rows are empty", async () => {
    const db = { insertInto: vi.fn() };
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await ga4AnalysisTask.steps[1]!.run(ctx as never, { rows: [], runId: "run-1" });
    expect(db.insertInto).not.toHaveBeenCalled();
    expect(result).toEqual({ written: 0 });
  });
});
