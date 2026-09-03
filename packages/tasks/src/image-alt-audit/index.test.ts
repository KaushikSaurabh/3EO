import { describe, it, expect, vi } from "vitest";
import { imageAltAuditTask, toFindingsRows } from "./index.js";
import type { CrawlResult } from "../types.js";

vi.mock("@3eo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@3eo/db")>();
  return {
    ...actual,
    withTenant: vi.fn(async (_db, _tenantId, fn) => fn(_db)),
  };
});

const sampleCrawlResult: CrawlResult = {
  startUrl: "https://example.com",
  totalCrawled: 2,
  pages: [
    {
      url: "https://example.com/",
      statusCode: 200,
      internalLinks: [],
      images: [
        { src: "https://example.com/logo.png", alt: "Logo", status: "present" },
        { src: "https://example.com/missing.png", alt: null, status: "missing" },
        { src: "https://example.com/decorative.png", alt: "", status: "empty" },
      ],
    },
    {
      url: "https://example.com/about",
      statusCode: 200,
      internalLinks: [],
      images: [
        { src: "https://example.com/team.png", alt: null, status: "missing" },
      ],
    },
  ],
};

describe("toFindingsRows (pure)", () => {
  it("filters out images with present and empty alt attributes, leaving only missing", () => {
    const rows = toFindingsRows(sampleCrawlResult, {
      tenantId: "t1",
      taskId: "image-alt-audit",
      runId: "r1",
    });

    expect(rows).toHaveLength(2);

    expect(rows[0]?.entity_url).toBe("https://example.com/");
    expect(rows[0]?.finding_type).toBe("missing_alt_text");
    expect(rows[0]?.severity).toBe("warning");
    expect(rows[0]?.detail).toMatchObject({ src: "https://example.com/missing.png" });

    expect(rows[1]?.entity_url).toBe("https://example.com/about");
    expect(rows[1]?.finding_type).toBe("missing_alt_text");
    expect(rows[1]?.severity).toBe("warning");
    expect(rows[1]?.detail).toMatchObject({ src: "https://example.com/team.png" });
  });

  it("stamps every finding with tenant_id, task_id, run_id", () => {
    const rows = toFindingsRows(sampleCrawlResult, {
      tenantId: "tenant-123",
      taskId: "image-alt-audit",
      runId: "run-456",
    });

    for (const r of rows) {
      expect(r.tenant_id).toBe("tenant-123");
      expect(r.task_id).toBe("image-alt-audit");
      expect(r.run_id).toBe("run-456");
    }
  });

  it("returns empty array when no missing alt issues are present", () => {
    const healthyResult: CrawlResult = {
      startUrl: "https://example.com",
      totalCrawled: 1,
      pages: [
        {
          url: "https://example.com/",
          statusCode: 200,
          internalLinks: [],
          images: [
            { src: "https://example.com/logo.png", alt: "Logo", status: "present" },
            { src: "https://example.com/decorative.png", alt: "", status: "empty" },
          ],
        },
      ],
    };
    expect(toFindingsRows(healthyResult, { tenantId: "t1", taskId: "image-alt-audit", runId: "r1" })).toEqual([]);
  });
});

describe("imageAltAuditTask.steps[0] (crawl)", () => {
  it("calls crawler.crawl for the given siteUrl", async () => {
    const crawl = vi.fn().mockResolvedValue(sampleCrawlResult);

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { crawler: { crawl } },
    };

    const result = await imageAltAuditTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com",
      runId: "run-1",
    });

    expect(crawl).toHaveBeenCalledTimes(1);
    expect(crawl).toHaveBeenCalledWith("https://example.com");
    expect(result).toEqual({ crawlResult: sampleCrawlResult, runId: "run-1" });
  });

  it("throws clear error if crawler client is missing", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    await expect(
      imageAltAuditTask.steps[0]!.run(ctx as never, {
        siteUrl: "https://example.com",
        runId: "run-1",
      })
    ).rejects.toThrow(/crawler client is not configured/);
  });
});

describe("imageAltAuditTask.steps[1] (write)", () => {
  it("does not touch DB if there are no findings", async () => {
    const db = {};
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const emptyCrawlResult: CrawlResult = {
      startUrl: "https://example.com",
      totalCrawled: 1,
      pages: [
        {
          url: "https://example.com/",
          statusCode: 200,
          internalLinks: [],
          images: [{ src: "logo.png", alt: "Logo", status: "present" }],
        },
      ],
    };

    const result = await imageAltAuditTask.steps[1]!.run(ctx as never, {
      crawlResult: emptyCrawlResult,
      runId: "run-1",
    });

    expect(result).toEqual({ processed: 0, updated: 0, inserted: 0 });
  });

  it("inserts new finding when no active existing finding exists", async () => {
    const insertExecute = vi.fn().mockResolvedValue(undefined);
    const insertValues = vi.fn().mockReturnValue({ execute: insertExecute });
    const insertInto = vi.fn().mockReturnValue({ values: insertValues });

    const selectTakeFirst = vi.fn().mockResolvedValue(undefined);
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectFrom = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue(whereChain),
      }),
    });

    const db = {
      selectFrom,
      insertInto,
      updateTable: vi.fn(),
    };

    const ctx = {
      tenantId: "00000000-0000-0000-0000-000000000001",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const singleIssueResult: CrawlResult = {
      startUrl: "https://example.com",
      totalCrawled: 1,
      pages: [
        {
          url: "https://example.com/404",
          statusCode: 404,
          internalLinks: [],
          images: [{ src: "missing.png", alt: null, status: "missing" }],
        },
      ],
    };

    const result = await imageAltAuditTask.steps[1]!.run(ctx as never, {
      crawlResult: singleIssueResult,
      runId: "run-1",
    });

    expect(insertInto).toHaveBeenCalledWith("findings");
    expect(result).toEqual({ processed: 1, updated: 0, inserted: 1 });
  });

  it("updates existing finding last_seen_at when active finding exists", async () => {
    const updateExecute = vi.fn().mockResolvedValue(undefined);
    const updateWhere = vi.fn().mockReturnValue({ execute: updateExecute });
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    const updateTable = vi.fn().mockReturnValue({ set: updateSet });

    const selectTakeFirst = vi.fn().mockResolvedValue({ id: "finding-existing-1" });
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectFrom = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue(whereChain),
      }),
    });

    const db = {
      selectFrom,
      insertInto: vi.fn(),
      updateTable,
    };

    const ctx = {
      tenantId: "00000000-0000-0000-0000-000000000001",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const singleIssueResult: CrawlResult = {
      startUrl: "https://example.com",
      totalCrawled: 1,
      pages: [
        {
          url: "https://example.com/404",
          statusCode: 404,
          internalLinks: [],
          images: [{ src: "missing.png", alt: null, status: "missing" }],
        },
      ],
    };

    const result = await imageAltAuditTask.steps[1]!.run(ctx as never, {
      crawlResult: singleIssueResult,
      runId: "run-2",
    });

    expect(updateTable).toHaveBeenCalledWith("findings");
    expect(result).toEqual({ processed: 1, updated: 1, inserted: 0 });
  });
});
