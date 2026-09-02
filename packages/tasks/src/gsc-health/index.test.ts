import { describe, it, expect, vi } from "vitest";
import { gscHealthTask, toMetricsRows } from "./index.js";
import type { GscSearchAnalyticsRow } from "../types.js";

const sampleRows: GscSearchAnalyticsRow[] = [
  { date: "2026-09-01", clicks: 10, impressions: 200, ctr: 0.05, position: 8.2 },
  { date: "2026-08-31", clicks: 7, impressions: 150, ctr: 0.0467, position: 9.1 },
];

describe("toMetricsRows (pure)", () => {
  it("produces 4 metric rows per GSC row (clicks/impressions/ctr/position)", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "gsc-health", runId: "r1" });
    expect(out).toHaveLength(sampleRows.length * 4);
  });

  it("carries period_date through unchanged — this is what the upsert key relies on", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "gsc-health", runId: "r1" });
    expect(out.filter((r) => r.metric_key === "gsc_clicks").map((r) => r.period_date)).toEqual([
      "2026-09-01",
      "2026-08-31",
    ]);
  });

  it("stamps every row with the given tenant/task/run", () => {
    const out = toMetricsRows(sampleRows, { tenantId: "t1", taskId: "gsc-health", runId: "r1" });
    for (const row of out) {
      expect(row.tenant_id).toBe("t1");
      expect(row.task_id).toBe("gsc-health");
      expect(row.run_id).toBe("r1");
    }
  });

  it("returns an empty array for an empty input, not an error", () => {
    expect(toMetricsRows([], { tenantId: "t1", taskId: "gsc-health", runId: "r1" })).toEqual([]);
  });
});

describe("gscHealthTask.steps[0] (fetch)", () => {
  it("calls the injected gsc client with the site URL and date range, not an ambient one", async () => {
    const fetchSearchAnalytics = vi.fn().mockResolvedValue(sampleRows);
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { gsc: { fetchSearchAnalytics } },
    };
    const result = await gscHealthTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-1",
      periodDates: ["2026-09-01", "2026-08-31"],
    });
    expect(fetchSearchAnalytics).toHaveBeenCalledWith("https://example.com/", {
      startDate: "2026-08-31",
      endDate: "2026-09-01",
    });
    expect(result).toEqual({ rows: sampleRows, runId: "run-1" });
  });

  it("throws a clear error if no gsc client was configured, instead of a confusing crash later", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };
    await expect(
      gscHealthTask.steps[0]!.run(ctx as never, {
        siteUrl: "https://example.com/",
        runId: "run-1",
        periodDates: ["2026-09-01"],
      })
    ).rejects.toThrow(/gsc client is not configured/);
  });
});

describe("gscHealthTask.steps[1] (write)", () => {
  it("upserts on (tenant_id, metric_key, dimensions_hash, period_date) — not a plain insert", async () => {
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

    const result = await gscHealthTask.steps[1]!.run(ctx as never, {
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

  it("writes nothing and does not call the DB for an empty fetch result", async () => {
    const db = { insertInto: vi.fn() };
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };
    const result = await gscHealthTask.steps[1]!.run(ctx as never, { rows: [], runId: "run-1" });
    expect(db.insertInto).not.toHaveBeenCalled();
    expect(result).toEqual({ written: 0 });
  });
});
