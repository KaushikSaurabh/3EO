import { describe, it, expect, vi } from "vitest";
import { BREAKDOWN_LIMIT, breakdownWindow, gscHealthTask, toBreakdownRows, toMetricsRows } from "./index.js";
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
    // The site and the run day travel on, so the later steps can fetch what is behind the totals.
    expect(result).toEqual({ rows: sampleRows, runId: "run-1", siteUrl: "https://example.com/", today: "2026-09-01" });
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
    expect(result).toMatchObject({ written: sampleRows.length * 4, runId: "run-1" });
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
    expect(result).toMatchObject({ written: 0, runId: "run-1" });
  });
});

const ctxWith = (clients: unknown, db: unknown = {}) => ({ tenantId: "t1", db: db as never, logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, usage: { record: vi.fn() }, clients });
const query = (name: string, impressions: number) => ({ query: name, clicks: 1, impressions, ctr: 0.1, position: 7.5 });
const page = (address: string, impressions: number) => ({ page: address, clicks: 2, impressions, ctr: 0.2, position: 3.2 });

describe("top searches and pages (pure)", () => {
  it("uses the 28 days that end 3 days before the run, because newer figures are not final", () => {
    expect(breakdownWindow("2026-12-09")).toEqual({ startDate: "2026-11-09", endDate: "2026-12-06" });
    expect(breakdownWindow("2026-03-02")).toEqual({ startDate: "2026-01-31", endDate: "2026-02-27" });
  });

  it("makes one dated row per search and per page: value is times shown, clicks and position travel with it", () => {
    const rows = toBreakdownRows({ queries: [query("nirf ranking", 120)], pages: [page("https://example.com/a", 300)], window: { startDate: "2026-11-09", endDate: "2026-12-06" } }, { tenantId: "t1", taskId: "gsc-health", runId: "r1" });
    expect(rows).toEqual([
      { tenant_id: "t1", task_id: "gsc-health", run_id: "r1", metric_key: "gsc_top_query", dimensions: { query: "nirf ranking", clicks: 1, position: 7.5, windowStart: "2026-11-09" }, dimensions_hash: "nirf ranking", period_date: "2026-12-06", value: 120 },
      { tenant_id: "t1", task_id: "gsc-health", run_id: "r1", metric_key: "gsc_top_page", dimensions: { page: "https://example.com/a", clicks: 2, position: 3.2, windowStart: "2026-11-09" }, dimensions_hash: "https://example.com/a", period_date: "2026-12-06", value: 300 },
    ]);
  });

  it("keeps at most the limit, drops blanks, and never emits two rows with one identity", () => {
    const many = Array.from({ length: BREAKDOWN_LIMIT + 20 }, (_, i) => query(`search ${i}`, 1000 - i));
    const rows = toBreakdownRows({ queries: [query("  ", 5), query("dup", 9), query(" dup ", 4), ...many], pages: [], window: { startDate: "a", endDate: "b" } }, { tenantId: "t", taskId: "k", runId: "r" });
    expect(rows).toHaveLength(BREAKDOWN_LIMIT);
    expect(rows.filter((r) => r.dimensions_hash === "dup")).toHaveLength(1);
    expect(rows.find((r) => r.dimensions_hash === "dup")!.value).toBe(9);
    expect(new Set(rows.map((r) => r.dimensions_hash)).size).toBe(rows.length);
  });
});

describe("gscHealthTask fetch_breakdown and write_breakdown", () => {
  const fetchStep = gscHealthTask.steps[2]!, writeStep = gscHealthTask.steps[3]!;

  it("is named so a stored result is found again", () => {
    expect(gscHealthTask.steps.map((s) => s.name)).toEqual(["fetch", "write", "fetch_breakdown", "write_breakdown"]);
  });

  it("asks Google for the top searches and pages of the settled 28-day window", async () => {
    const fetchTopQueries = vi.fn().mockResolvedValue([query("a", 9)]), fetchTopPages = vi.fn().mockResolvedValue([page("https://example.com/", 4)]);
    const result = await fetchStep.run(ctxWith({ gsc: { fetchTopQueries, fetchTopPages } }) as never, { runId: "r1", siteUrl: "sc-domain:example.com", today: "2026-12-09" });
    const window = { startDate: "2026-11-09", endDate: "2026-12-06" };
    expect(fetchTopQueries).toHaveBeenCalledWith("sc-domain:example.com", window, BREAKDOWN_LIMIT);
    expect(fetchTopPages).toHaveBeenCalledWith("sc-domain:example.com", window, BREAKDOWN_LIMIT);
    expect(result).toEqual({ skipped: false, runId: "r1", queries: [query("a", 9)], pages: [page("https://example.com/", 4)], window });
  });

  it("says it was skipped, never that the window was empty, when it has no client or no site", async () => {
    const full = { fetchTopQueries: vi.fn(), fetchTopPages: vi.fn() };
    for (const [clients, input] of [
      [{}, { runId: "r1", siteUrl: "s", today: "2026-12-09" }],
      [{ gsc: { fetchTopQueries: vi.fn() } }, { runId: "r1", siteUrl: "s", today: "2026-12-09" }],
      // A result stored by the earlier version of the first two steps carries no site or day.
      [{ gsc: full }, { runId: "r1" }],
    ] as const) expect(await fetchStep.run(ctxWith(clients) as never, input)).toEqual({ skipped: true, runId: "r1" });
    expect(full.fetchTopQueries).not.toHaveBeenCalled();
  });

  it("lets a failed request fail the step, so it is seen and retried", async () => {
    const gsc = { fetchTopQueries: vi.fn().mockRejectedValue(new Error("quota exceeded")), fetchTopPages: vi.fn() };
    await expect(fetchStep.run(ctxWith({ gsc }) as never, { runId: "r1", siteUrl: "s", today: "2026-12-09" })).rejects.toThrow("quota exceeded");
  });

  it("replaces the value and the travelling figures when the same day is written again", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    let updated: Record<string, unknown> = {};
    const oc = { columns: vi.fn().mockReturnThis(), doUpdateSet: vi.fn((cb: (eb: { ref: (name: string) => string }) => Record<string, unknown>) => { updated = cb({ ref: (name) => name }); return oc; }) };
    const values = vi.fn().mockReturnValue({ onConflict: vi.fn((cb: (o: typeof oc) => unknown) => { cb(oc); return { execute }; }) });
    const db = { insertInto: vi.fn().mockReturnValue({ values }) };
    const result = await writeStep.run(ctxWith({}, db) as never, { skipped: false, runId: "r1", queries: [query("a", 9)], pages: [page("https://example.com/", 4)], window: { startDate: "2026-11-09", endDate: "2026-12-06" } });
    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(oc.columns).toHaveBeenCalledWith(["tenant_id", "metric_key", "dimensions_hash", "period_date"]);
    expect(updated).toMatchObject({ value: "excluded.value", dimensions: "excluded.dimensions" });
    expect(values.mock.calls[0]![0]).toHaveLength(2);
    expect(values.mock.calls[0]![0][0]).toMatchObject({ value: "9", dimensions: JSON.stringify({ query: "a", clicks: 1, position: 7.5, windowStart: "2026-11-09" }) });
    expect(result).toEqual({ written: 2, skipped: false });
  });

  it("touches nothing when the fetch was skipped or came back empty, and says which", async () => {
    const db = { insertInto: vi.fn() };
    expect(await writeStep.run(ctxWith({}, db) as never, { skipped: true, runId: "r1" })).toEqual({ written: 0, skipped: true });
    expect(await writeStep.run(ctxWith({}, db) as never, { skipped: false, runId: "r1", queries: [], pages: [], window: { startDate: "a", endDate: "b" } })).toEqual({ written: 0, skipped: false });
    expect(db.insertInto).not.toHaveBeenCalled();
  });
});
