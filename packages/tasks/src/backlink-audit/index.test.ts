import { describe, it, expect, vi } from "vitest";
import { backlinkAuditTask } from "./index.js";

describe("backlinkAuditTask.steps[0] (audit)", () => {
  it("writes metrics and findings for a toxic backlink profile (spam score >= 30)", async () => {
    const fetchBacklinksSummary = vi.fn().mockResolvedValue({
      data: {
        rank: 50,
        backlinks: 1000,
        backlinksSpamScore: 35,
        referringDomains: 200,
      },
      costUsd: 0.05,
    });
    
    const usageRecord = vi.fn().mockResolvedValue(undefined);

    const executeMetrics = vi.fn().mockResolvedValue(undefined);
    const onConflictMetrics = vi.fn().mockReturnValue({ execute: executeMetrics });
    const valuesMetrics = vi.fn().mockReturnValue({ onConflict: onConflictMetrics });

    const executeFindings = vi.fn().mockResolvedValue(undefined);
    const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
    const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "id-1" }) });
    const valuesFindings = vi.fn().mockReturnValue({ returning, execute: executeFindings });

    const updateWhere1 = vi.fn().mockReturnValue({ execute: executeFindings });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute: executeFindings });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute: executeFindings });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute: executeFindings });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute: executeFindings });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const selectWhere5 = vi.fn().mockReturnValue({ executeTakeFirst });
    const selectWhere4 = vi.fn().mockReturnValue({ where: selectWhere5 });
    const selectWhere3 = vi.fn().mockReturnValue({ where: selectWhere4 });
    const selectWhere2 = vi.fn().mockReturnValue({ where: selectWhere3 });
    const selectWhere1 = vi.fn().mockReturnValue({ where: selectWhere2 });
    const select = vi.fn().mockReturnValue({ where: selectWhere1 });
    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = {
      insertInto: vi.fn((table) => {
        if (table === "metrics") {
          return { values: valuesMetrics };
        }
        if (table === "findings") {
          return { values: valuesFindings };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
      selectFrom,
      updateTable
    };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: usageRecord },
      clients: { dataforseo: { fetchBacklinksSummary } },
    };

    const result = await backlinkAuditTask.steps[0]!.run(ctx as never, {
      target: "https://example.com",
      runId: "run-1",
    });

    expect(fetchBacklinksSummary).toHaveBeenCalledWith("https://example.com");
    expect(usageRecord).toHaveBeenCalledWith("dataforseo", 0.05);
    
    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(valuesMetrics).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          tenant_id: "t1",
          task_id: "backlink-audit",
          run_id: "run-1",
          metric_key: "backlinks_summary",
          value: "1000",
          dimensions: JSON.stringify({ rank: 50, referringDomains: 200, backlinksSpamScore: 35 }),
        }),
      ])
    );
    expect(executeMetrics).toHaveBeenCalled();

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(valuesFindings).toHaveBeenCalledWith(
        expect.objectContaining({
          tenant_id: "t1",
          task_id: "backlink-audit",
          run_id: "run-1",
          finding_type: "toxic_backlink_profile",
          severity: "warning",
          entity_url: "https://example.com",
          detail: JSON.stringify({ rank: 50, backlinks: 1000, referringDomains: 200, backlinksSpamScore: 35 }),
        })
    );
    expect(executeFindings).toHaveBeenCalled();

    expect(result).toEqual({ metricsWritten: 1, findingsWritten: 1, costUsd: 0.05 });
  });

  it("writes metrics but no findings when spam score is < 30", async () => {
    const fetchBacklinksSummary = vi.fn().mockResolvedValue({
      data: {
        rank: 50,
        backlinks: 500,
        backlinksSpamScore: 15,
        referringDomains: 100,
      },
      costUsd: 0.05,
    });
    
    const usageRecord = vi.fn().mockResolvedValue(undefined);

    const executeMetrics = vi.fn().mockResolvedValue(undefined);
    const onConflictMetrics = vi.fn().mockReturnValue({ execute: executeMetrics });
    const valuesMetrics = vi.fn().mockReturnValue({ onConflict: onConflictMetrics });

    const executeFindings = vi.fn().mockResolvedValue(undefined);
    const updateWhere1 = vi.fn().mockReturnValue({ execute: executeFindings });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute: executeFindings });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute: executeFindings });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute: executeFindings });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute: executeFindings });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });
    const db = {
      insertInto: vi.fn((table) => {
        if (table === "metrics") {
          return { values: valuesMetrics };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
      updateTable,
    };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: usageRecord },
      clients: { dataforseo: { fetchBacklinksSummary } },
    };

    const result = await backlinkAuditTask.steps[0]!.run(ctx as never, {
      target: "https://example.com",
      runId: "run-2",
    });

    expect(fetchBacklinksSummary).toHaveBeenCalledWith("https://example.com");
    expect(usageRecord).toHaveBeenCalledWith("dataforseo", 0.05);

    expect(db.insertInto).toHaveBeenCalledWith("metrics");
    expect(valuesMetrics).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          tenant_id: "t1",
          task_id: "backlink-audit",
          run_id: "run-2",
          metric_key: "backlinks_summary",
          value: "500",
          dimensions: JSON.stringify({ rank: 50, referringDomains: 100, backlinksSpamScore: 15 }),
        }),
      ])
    );
    expect(executeMetrics).toHaveBeenCalled();

    // Verify findings was not called
    expect(db.insertInto).not.toHaveBeenCalledWith("findings");

    expect(result).toEqual({ metricsWritten: 1, findingsWritten: 0, costUsd: 0.05 });
  });

  it("throws an error if dataforseo client is missing", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {}, // no dataforseo
    };

    await expect(
      backlinkAuditTask.steps[0]!.run(ctx as never, {
        target: "https://example.com",
        runId: "run-3",
      })
    ).rejects.toThrow("backlink-audit: dataforseo client is not configured on ctx.clients.dataforseo");
  });
});

describe("backlinkAuditTask.steps[1] (gap-analysis)", () => {
  it("skips gracefully when no competitor domains are configured", async () => {
    const executeFindings = vi.fn().mockResolvedValue(undefined);
    const updateWhere1 = vi.fn().mockReturnValue({ execute: executeFindings });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute: executeFindings });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute: executeFindings });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute: executeFindings });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere4 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const db = { updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { dataforseo: { fetchBacklinkGap: vi.fn() } },
    };

    const result = await backlinkAuditTask.steps[1]!.run(ctx as never, {
      target: "https://example.com",
      runId: "run-1",
      competitorDomains: [],
    });

    expect(result).toEqual({ findingsWritten: 0, costUsd: 0 });
    expect(ctx.clients.dataforseo.fetchBacklinkGap).not.toHaveBeenCalled();
    expect(updateTable).toHaveBeenCalledWith("findings");
  });

  it("fetches gap domains and writes info findings using SELECT-then-upsert", async () => {
    const fetchBacklinkGap = vi.fn().mockResolvedValue({
      data: [
        {
          domain: "opportunity.com",
          rank: 200,
          backlinks: 50,
          referringDomains: 10,
          targetIntersection: { "1": 5 },
        },
      ],
      costUsd: 0.02,
    });

    const usageRecord = vi.fn().mockResolvedValue(undefined);

    const executeFindings = vi.fn().mockResolvedValue(undefined);
    const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
    const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "gap-1" }) });
    const valuesFindings = vi.fn().mockReturnValue({ returning, execute: executeFindings });

    const updateWhere1 = vi.fn().mockReturnValue({ execute: executeFindings });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute: executeFindings });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute: executeFindings });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute: executeFindings });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute: executeFindings });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const selectWhere5 = vi.fn().mockReturnValue({ executeTakeFirst });
    const selectWhere4 = vi.fn().mockReturnValue({ where: selectWhere5 });
    const selectWhere3 = vi.fn().mockReturnValue({ where: selectWhere4 });
    const selectWhere2 = vi.fn().mockReturnValue({ where: selectWhere3 });
    const selectWhere1 = vi.fn().mockReturnValue({ where: selectWhere2 });
    const select = vi.fn().mockReturnValue({ where: selectWhere1 });
    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = {
      insertInto: vi.fn().mockReturnValue({ values: valuesFindings }),
      selectFrom,
      updateTable,
    };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: usageRecord },
      clients: { dataforseo: { fetchBacklinkGap } },
    };

    const result = await backlinkAuditTask.steps[1]!.run(ctx as never, {
      target: "https://example.com",
      runId: "run-2",
      competitorDomains: ["comp1.com", "comp2.com"],
    });

    expect(fetchBacklinkGap).toHaveBeenCalledWith(["comp1.com", "comp2.com"], ["example.com"]);
    expect(usageRecord).toHaveBeenCalledWith("dataforseo", 0.02);

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(valuesFindings).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: "t1",
        task_id: "backlink-audit",
        run_id: "run-2",
        finding_type: "backlink_gap_opportunity",
        severity: "info",
        entity_url: "opportunity.com",
        detail: JSON.stringify({
          rank: 200,
          backlinks: 50,
          referringDomains: 10,
          targetIntersection: { "1": 5 },
        }),
      })
    );

    expect(result).toEqual({ findingsWritten: 1, costUsd: 0.02 });
  });

  it("throws an error if dataforseo client is missing when competitors are provided", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    await expect(
      backlinkAuditTask.steps[1]!.run(ctx as never, {
        target: "https://example.com",
        runId: "run-3",
        competitorDomains: ["comp1.com"],
      })
    ).rejects.toThrow("backlink-audit: dataforseo client is not configured on ctx.clients.dataforseo");
  });
});
