import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  checkBlockedBots,
  isCsrShell,
  aiCrawlerAuditTask,
} from "./index.js";

describe("checkBlockedBots", () => {
  it("detects when GPTBot or ClaudeBot is disallowed specifically", () => {
    const robotsTxt = `
User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /admin
    `;

    const blocked = checkBlockedBots(robotsTxt);
    expect(blocked).toContain("GPTBot");
    expect(blocked).not.toContain("ClaudeBot");
  });

  it("detects when wildcard Disallow: / blocks all bots", () => {
    const robotsTxt = `
User-agent: *
Disallow: /
    `;

    const blocked = checkBlockedBots(robotsTxt);
    expect(blocked).toEqual(["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"]);
  });

  it("returns empty array if bots are allowed", () => {
    const robotsTxt = `
User-agent: GPTBot
Allow: /

User-agent: *
Disallow: /private/
    `;

    const blocked = checkBlockedBots(robotsTxt);
    expect(blocked).toEqual([]);
  });
});

describe("isCsrShell", () => {
  it("returns true for an empty <div id='root'></div> with no server content", () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head><title>App</title></head>
        <body>
          <div id="root"></div>
          <script src="/bundle.js"></script>
        </body>
      </html>
    `;
    expect(isCsrShell(html)).toBe(true);
  });

  it("returns false for a server-rendered page with content", () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head><title>Full Site</title></head>
        <body>
          <div id="root">
            <h1>Welcome to Our Platform</h1>
            <p>This is server-rendered HTML content for AI crawlers to read.</p>
          </div>
        </body>
      </html>
    `;
    expect(isCsrShell(html)).toBe(false);
  });
});

describe("aiCrawlerAuditTask step 1 (audit-robots-and-html)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("fetches robots.txt and homepage HTML and checks findings", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url.endsWith("robots.txt")) {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve("User-agent: GPTBot\nDisallow: /"),
        });
      }
      if (url === "https://example.com/") {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve("<html><body><div id='root'></div></body></html>"),
        });
      }
      return Promise.reject(new Error("Unknown URL"));
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com",
      runId: "run-123",
    });

    expect(res).toEqual({
      siteUrl: "https://example.com/",
      runId: "run-123",
      blockedBots: ["GPTBot"],
      isCsr: true,
      robotsFetchFailed: false,
      htmlFetchFailed: false,
    });
  });

  it("marks robotsFetchFailed/htmlFetchFailed on a thrown fetch error, not a silent all-clear", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(
      new TypeError("fetch failed")
    );

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[0]!.run(ctx as never, {
      siteUrl: "sc-domain:example.com",
      runId: "run-123",
    });

    expect(res.robotsFetchFailed).toBe(true);
    expect(res.htmlFetchFailed).toBe(true);
    // Must NOT look like a clean pass
    expect(res.blockedBots).toEqual([]);
    expect(res.isCsr).toBe(false);
  });

  it("does not treat a 404 robots.txt as a failure - missing robots.txt is normal", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (url.endsWith("robots.txt")) {
        return Promise.resolve({ ok: false, status: 404 });
      }
      return Promise.resolve({
        ok: true,
        text: () => Promise.resolve("<html><body><h1>Hi</h1></body></html>"),
      });
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com",
      runId: "run-123",
    });

    expect(res.robotsFetchFailed).toBe(false);
  });
});

describe("aiCrawlerAuditTask step 2 (write-findings)", () => {
  it("inserts findings into DB when blocked bots and CSR shell are detected", async () => {
    const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
    const execute = vi.fn().mockResolvedValue(undefined);
    const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "id-1" }) });
    const values = vi.fn().mockReturnValue({ returning, execute });
    const insertInto = vi.fn().mockReturnValue({ values });

    const updateWhere1 = vi.fn().mockReturnValue({ execute });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const selectWhere5 = vi.fn().mockReturnValue({ executeTakeFirst });
    const selectWhere4 = vi.fn().mockReturnValue({ where: selectWhere5 });
    const selectWhere3 = vi.fn().mockReturnValue({ where: selectWhere4 });
    const selectWhere2 = vi.fn().mockReturnValue({ where: selectWhere3 });
    const selectWhere1 = vi.fn().mockReturnValue({ where: selectWhere2 });
    const select = vi.fn().mockReturnValue({ where: selectWhere1 });
    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = { insertInto, selectFrom, updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[1]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-123",
      blockedBots: ["ClaudeBot"],
      isCsr: true,
    });

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(values).toHaveBeenCalledWith(expect.objectContaining(
      {
        tenant_id: "t1",
        task_id: "ai-crawler-audit",
        run_id: "run-123",
        finding_type: "crawler_access_blocked",
        severity: "error",
        entity_url: "https://example.com/robots.txt",
        detail: JSON.stringify({ blockedBots: ["ClaudeBot"] }),
      }));
    expect(res).toEqual({ findingsCount: 2 });
  });

  it("skips DB write when no findings exist", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const updateWhere1 = vi.fn().mockReturnValue({ execute });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });
    const db = { insertInto: vi.fn(), updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[1]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-123",
      blockedBots: [],
      isCsr: false,
    });

    expect(db.insertInto).not.toHaveBeenCalled();
    expect(res).toEqual({ findingsCount: 0 });
  });

  it("records a fetch_failed finding instead of silently passing when both fetches failed", async () => {
    const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
    const execute = vi.fn().mockResolvedValue(undefined);
    const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "id-1" }) });
    const values = vi.fn().mockReturnValue({ returning, execute });
    const insertInto = vi.fn().mockReturnValue({ values });

    const updateWhere1 = vi.fn().mockReturnValue({ execute });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const selectWhere5 = vi.fn().mockReturnValue({ executeTakeFirst });
    const selectWhere4 = vi.fn().mockReturnValue({ where: selectWhere5 });
    const selectWhere3 = vi.fn().mockReturnValue({ where: selectWhere4 });
    const selectWhere2 = vi.fn().mockReturnValue({ where: selectWhere3 });
    const selectWhere1 = vi.fn().mockReturnValue({ where: selectWhere2 });
    const select = vi.fn().mockReturnValue({ where: selectWhere1 });
    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = { insertInto, selectFrom, updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await aiCrawlerAuditTask.steps[1]!.run(ctx as never, {
      siteUrl: "sc-domain:example.com",
      runId: "run-123",
      blockedBots: [],
      isCsr: false,
      robotsFetchFailed: true,
      htmlFetchFailed: true,
    });

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(values).toHaveBeenCalledWith(expect.objectContaining(
      {
        tenant_id: "t1",
        task_id: "ai-crawler-audit",
        run_id: "run-123",
        finding_type: "fetch_failed",
        severity: "error",
        entity_url: "sc-domain:example.com",
        detail: JSON.stringify({
          message: "Could not fetch robots.txt and homepage HTML - audit incomplete for this run",
        }),
      }));
    expect(res).toEqual({ findingsCount: 1 });
  });
});
