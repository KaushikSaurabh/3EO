import { describe, it, expect, vi } from "vitest";
import { internalLinkingAuditTask, toInternalLinkingAuditFindingsRows } from "./index.js";
import type { CrawlResult } from "../types.js";

vi.mock("@3eo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@3eo/db")>();
  return {
    ...actual,
    withTenant: vi.fn(async (_db, _tenantId, fn) => fn(_db)),
  };
});

describe("toInternalLinkingAuditFindingsRows (pure)", () => {
  it("generates broken_internal_link and unreachable_internal_link findings based on internal links", () => {
    const result: CrawlResult = {
      startUrl: "https://example.com/",
      totalCrawled: 3,
      pages: [
        {
          url: "https://example.com/",
          statusCode: 200,
          internalLinks: ["https://example.com/about", "https://example.com/broken", "https://example.com/blocked"],
          images: [],
        },
        {
          url: "https://example.com/about",
          statusCode: 200,
          internalLinks: ["https://example.com/broken"],
          images: [],
        },
        {
          url: "https://example.com/broken",
          statusCode: 404, // This link is broken (404)
          internalLinks: [],
          images: [],
        },
        // 'https://example.com/blocked' is entirely missing from pages, meaning it is unreachable
      ],
    };

    const ctx = { tenantId: "t1", taskId: "internal-linking-audit", runId: "r1" };
    const findings = toInternalLinkingAuditFindingsRows(result, ctx);

    // Expect 3 findings total:
    // 1. https://example.com/ -> broken_internal_link (https://example.com/broken - 404)
    // 2. https://example.com/ -> unreachable_internal_link (https://example.com/blocked)
    // 3. https://example.com/about -> broken_internal_link (https://example.com/broken - 404)
    
    expect(findings).toHaveLength(3);

    // Finding 1 (broken)
    const homepageBroken = findings.find(f => f.entity_url === "https://example.com/" && f.finding_type === "broken_internal_link");
    expect(homepageBroken).toBeDefined();
    expect(homepageBroken?.severity).toBe("error");
    expect(homepageBroken?.detail).toEqual({ links: [{ targetUrl: "https://example.com/broken", statusCode: 404 }] });

    // Finding 2 (unreachable)
    const homepageUnreachable = findings.find(f => f.entity_url === "https://example.com/" && f.finding_type === "unreachable_internal_link");
    expect(homepageUnreachable).toBeDefined();
    expect(homepageUnreachable?.severity).toBe("warning");
    expect(homepageUnreachable?.detail).toEqual({ links: [{ targetUrl: "https://example.com/blocked" }] });

    // Finding 3 (broken from about)
    const aboutBroken = findings.find(f => f.entity_url === "https://example.com/about" && f.finding_type === "broken_internal_link");
    expect(aboutBroken).toBeDefined();
    expect(aboutBroken?.severity).toBe("error");
    expect(aboutBroken?.detail).toEqual({ links: [{ targetUrl: "https://example.com/broken", statusCode: 404 }] });

    // All should be properly stamped
    for (const f of findings) {
      expect(f.tenant_id).toBe("t1");
      expect(f.task_id).toBe("internal-linking-audit");
      expect(f.run_id).toBe("r1");
    }
  });

  it("handles a page returning 0 statusCode (e.g. failed fetch)", () => {
    const result: CrawlResult = {
      startUrl: "https://example.com/",
      totalCrawled: 2,
      pages: [
        {
          url: "https://example.com/",
          statusCode: 200,
          internalLinks: ["https://example.com/bad-dns"],
          images: [],
        },
        {
          url: "https://example.com/bad-dns",
          statusCode: 0,
          internalLinks: [],
          images: [],
        }
      ],
    };

    const ctx = { tenantId: "t1", taskId: "internal-linking-audit", runId: "r1" };
    const findings = toInternalLinkingAuditFindingsRows(result, ctx);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.entity_url).toBe("https://example.com/");
    expect(findings[0]?.finding_type).toBe("broken_internal_link");
    expect(findings[0]?.severity).toBe("error");
    expect(findings[0]?.detail).toEqual({ links: [{ targetUrl: "https://example.com/bad-dns", statusCode: 0 }] });
  });

  it("returns no findings when all internal links are healthy", () => {
    const result: CrawlResult = {
      startUrl: "https://example.com/",
      totalCrawled: 2,
      pages: [
        {
          url: "https://example.com/",
          statusCode: 200,
          internalLinks: ["https://example.com/about"],
          images: [],
        },
        {
          url: "https://example.com/about",
          statusCode: 200,
          internalLinks: ["https://example.com/"],
          images: [],
        },
      ],
    };

    const ctx = { tenantId: "t1", taskId: "internal-linking-audit", runId: "r1" };
    const findings = toInternalLinkingAuditFindingsRows(result, ctx);
    expect(findings).toHaveLength(0);
  });
});

describe("internalLinkingAuditTask.steps[0] (crawl)", () => {
  it("calls crawler.crawl on the given siteUrl", async () => {
    const mockCrawl = vi.fn().mockResolvedValue({
      startUrl: "https://example.com/",
      totalCrawled: 1,
      pages: [],
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { crawler: { crawl: mockCrawl } },
    };

    const result = await internalLinkingAuditTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-1",
    });

    expect(mockCrawl).toHaveBeenCalledTimes(1);
    expect(mockCrawl).toHaveBeenCalledWith("https://example.com/");
    expect(result).toEqual({
      result: { startUrl: "https://example.com/", totalCrawled: 1, pages: [] },
      runId: "run-1",
    });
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
      internalLinkingAuditTask.steps[0]!.run(ctx as never, {
        siteUrl: "https://example.com/",
        runId: "run-1",
      })
    ).rejects.toThrow(/crawler client is not configured/);
  });
});

describe("internalLinkingAuditTask.steps[1] (write)", () => {
  it("does not touch DB if there are no findings", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await internalLinkingAuditTask.steps[1]!.run(ctx as never, {
      result: {
        startUrl: "https://example.com/",
        totalCrawled: 1,
        pages: [{ url: "https://example.com/", statusCode: 200, internalLinks: [], images: [] }],
      },
      runId: "run-1",
    });

    expect(result).toEqual({ processed: 0, updated: 0, inserted: 0 });
  });

  it("inserts new findings correctly", async () => {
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

    const db = { selectFrom, insertInto, updateTable: vi.fn() };

    const ctx = {
      tenantId: "00000000-0000-0000-0000-000000000001",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await internalLinkingAuditTask.steps[1]!.run(ctx as never, {
      result: {
        startUrl: "https://example.com/",
        totalCrawled: 2,
        pages: [
          { url: "https://example.com/", statusCode: 200, internalLinks: ["https://example.com/bad"], images: [] },
          { url: "https://example.com/bad", statusCode: 404, internalLinks: [], images: [] },
        ],
      },
      runId: "run-1",
    });

    expect(insertInto).toHaveBeenCalledWith("findings");
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
      finding_type: "broken_internal_link",
      entity_url: "https://example.com/",
    }));
    expect(result).toEqual({ processed: 1, updated: 0, inserted: 1 });
  });

  it("updates existing active findings correctly", async () => {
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

    const db = { selectFrom, insertInto: vi.fn(), updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await internalLinkingAuditTask.steps[1]!.run(ctx as never, {
      result: {
        startUrl: "https://example.com/",
        totalCrawled: 1,
        pages: [
          { url: "https://example.com/", statusCode: 200, internalLinks: ["https://example.com/unreachable"], images: [] },
        ],
      },
      runId: "run-2",
    });

    expect(updateTable).toHaveBeenCalledWith("findings");
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      run_id: "run-2",
      severity: "warning", // unreachable_internal_link severity
    }));
    expect(result).toEqual({ processed: 1, updated: 1, inserted: 0 });
  });
});
