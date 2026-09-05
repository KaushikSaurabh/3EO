import { describe, it, expect, vi } from "vitest";
import { psiCwvTask, toMetricsRows } from "./index.js";
import type { PsiResult } from "../types.js";

const sampleResults: PsiResult[] = [
  {
    strategy: "mobile",
    url: "https://example.com",
    metrics: {
      performanceScore: 85,
      lcp: 2200,
      cls: 0.04,
      inp: 110,
      fid: 12,
      source: "field",
    },
  },
  {
    strategy: "desktop",
    url: "https://example.com",
    metrics: {
      performanceScore: 98,
      lcp: 1100,
      cls: 0.01,
      inp: 45,
      fid: null,
      source: "field",
    },
  },
];

describe("toMetricsRows (pure)", () => {
  it("produces metric rows for both mobile and desktop strategies", () => {
    const out = toMetricsRows(sampleResults, {
      tenantId: "t1",
      taskId: "psi-cwv",
      runId: "r1",
      periodDate: "2026-09-02",
    });

    // 4 metrics per strategy (psi_performance_score, psi_lcp, psi_cls, psi_inp)
    expect(out).toHaveLength(8);
  });

  it("computes distinct dimensions_hash for mobile vs desktop so they don't collide on upsert", () => {
    const out = toMetricsRows(sampleResults, {
      tenantId: "t1",
      taskId: "psi-cwv",
      runId: "r1",
      periodDate: "2026-09-02",
    });

    const mobileHashes = out
      .filter((r) => r.dimensions.strategy === "mobile")
      .map((r) => r.dimensions_hash);
    const desktopHashes = out
      .filter((r) => r.dimensions.strategy === "desktop")
      .map((r) => r.dimensions_hash);

    expect(mobileHashes[0]).toBe("mobile_field");
    expect(desktopHashes[0]).toBe("desktop_field");
    expect(mobileHashes[0]).not.toBe(desktopHashes[0]);
  });

  it("stamps tenant_id, task_id, run_id, and period_date on all rows", () => {
    const out = toMetricsRows(sampleResults, {
      tenantId: "t1",
      taskId: "psi-cwv",
      runId: "r1",
      periodDate: "2026-09-02",
    });

    for (const r of out) {
      expect(r.tenant_id).toBe("t1");
      expect(r.task_id).toBe("psi-cwv");
      expect(r.run_id).toBe("r1");
      expect(r.period_date).toBe("2026-09-02");
    }
  });

  it("falls back to fid if inp is null", () => {
    const labResult: PsiResult[] = [
      {
        strategy: "mobile",
        url: "https://example.com",
        metrics: {
          performanceScore: 70,
          lcp: 3000,
          cls: 0.12,
          inp: null,
          fid: 40,
          source: "lab",
        },
      },
    ];

    const out = toMetricsRows(labResult, {
      tenantId: "t1",
      taskId: "psi-cwv",
      runId: "r1",
      periodDate: "2026-09-02",
    });

    const inpRow = out.find((r) => r.metric_key === "psi_inp");
    expect(inpRow?.value).toBe(40);
  });
});

describe("psiCwvTask.steps[0] (fetch)", () => {
  it("fetches both mobile and desktop strategies by default", async () => {
    const runPageSpeed = vi.fn().mockImplementation(async (url, strategy) => ({
      strategy,
      url,
      metrics: {
        performanceScore: 90,
        lcp: 1500,
        cls: 0.02,
        inp: 80,
        fid: null,
        source: "field",
      },
    }));

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { psi: { runPageSpeed } },
    };

    const res = await psiCwvTask.steps[0]!.run(ctx as never, {
      url: "https://example.com",
      runId: "run-1",
      periodDate: "2026-09-02",
    });

    expect(runPageSpeed).toHaveBeenCalledTimes(2);
    expect(runPageSpeed).toHaveBeenNthCalledWith(1, "https://example.com", "mobile");
    expect(runPageSpeed).toHaveBeenNthCalledWith(2, "https://example.com", "desktop");
    expect(res.results).toHaveLength(2);
    expect(res.periodDate).toBe("2026-09-02");
  });

  it("uses crux data if available and keeps psi performance score", async () => {
    const runPageSpeed = vi.fn().mockImplementation(async (url, strategy) => ({
      strategy,
      url,
      metrics: {
        performanceScore: 90,
        lcp: 3000,
        cls: 0.2,
        inp: 300,
        fid: null,
        source: "lab",
      },
    }));

    const queryRecord = vi.fn().mockResolvedValue({
      performanceScore: null,
      lcp: 1500,
      cls: 0.02,
      inp: 80,
      fid: 12,
      source: "field",
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { psi: { runPageSpeed }, crux: { queryRecord } },
    };

    const res = await psiCwvTask.steps[0]!.run(ctx as never, {
      url: "https://example.com",
      runId: "run-1",
      periodDate: "2026-09-02",
    });

    expect(queryRecord).toHaveBeenCalledTimes(1);
    expect(queryRecord).toHaveBeenCalledWith("https://example.com");

    expect(res.results).toHaveLength(2);

    // Performance score comes from PSI lab data
    expect(res.results[0].metrics.performanceScore).toBe(90);
    // Other metrics come from Crux
    expect(res.results[0].metrics.lcp).toBe(1500);
    expect(res.results[0].metrics.cls).toBe(0.02);
    expect(res.results[0].metrics.inp).toBe(80);
    expect(res.results[0].metrics.fid).toBe(12);
    expect(res.results[0].metrics.source).toBe("field");
  });

  it("falls back to psi data if crux is configured but returns null (no field data)", async () => {
    const runPageSpeed = vi.fn().mockImplementation(async (url, strategy) => ({
      strategy,
      url,
      metrics: {
        performanceScore: 90,
        lcp: 3000,
        cls: 0.2,
        inp: 300,
        fid: null,
        source: "lab",
      },
    }));

    const queryRecord = vi.fn().mockResolvedValue(null);

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { psi: { runPageSpeed }, crux: { queryRecord } },
    };

    const res = await psiCwvTask.steps[0]!.run(ctx as never, {
      url: "https://example.com",
      runId: "run-1",
      periodDate: "2026-09-02",
    });

    expect(queryRecord).toHaveBeenCalledTimes(1);

    // Metrics fall back to PSI lab data
    expect(res.results[0].metrics.performanceScore).toBe(90);
    expect(res.results[0].metrics.lcp).toBe(3000);
    expect(res.results[0].metrics.source).toBe("lab");
  });

  it("throws clear error if psi client is not configured", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    await expect(
      psiCwvTask.steps[0]!.run(ctx as never, {
        url: "https://example.com",
        runId: "run-1",
      })
    ).rejects.toThrow(/psi client is not configured/);
  });
});

describe("psiCwvTask.steps[1] (write)", () => {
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

    const result = await psiCwvTask.steps[1]!.run(ctx as never, {
      results: sampleResults,
      runId: "run-1",
      periodDate: "2026-09-02",
    });

    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(onConflictArg.columns).toHaveBeenCalledWith([
      "tenant_id",
      "metric_key",
      "dimensions_hash",
      "period_date",
    ]);
    expect(execute).toHaveBeenCalled();
    expect(result).toEqual({ written: 8 });
  });

  it("writes nothing if results array is empty", async () => {
    const db = { insertInto: vi.fn() };
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await psiCwvTask.steps[1]!.run(ctx as never, {
      results: [],
      runId: "run-1",
      periodDate: "2026-09-02",
    });

    expect(db.insertInto).not.toHaveBeenCalled();
    expect(result).toEqual({ written: 0 });
  });
});
