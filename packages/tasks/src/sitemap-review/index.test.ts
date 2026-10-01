import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sitemapReviewTask } from "./index.js";

describe("sitemapReviewTask step 1 (fetch-and-check-sitemap)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("fetches, parses sitemap XML and checks GSC status when sitemap exists and is valid", async () => {
    const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/page1</loc></url>
  <url><loc>https://example.com/page2</loc></url>
</urlset>`;

    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(sitemapXml),
    });

    const getSitemap = vi.fn().mockResolvedValue({
      path: "https://example.com/sitemap.xml",
      lastSubmitted: "2026-09-01",
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { gsc: { fetchSearchAnalytics: vi.fn(), getSitemap } },
    };

    const res = await sitemapReviewTask.steps[0]!.run(ctx as never, {
      siteUrl: "sc-domain:example.com",
      baseUrl: "https://example.com/",
      runId: "run-1",
    });

    expect(res).toEqual({
      siteUrl: "sc-domain:example.com",
      runId: "run-1",
      sitemapUrl: "https://example.com/sitemap.xml",
      fetchOk: true,
      parseOk: true,
      errorMessage: undefined,
      urlCount: 2,
      gscStatusChecked: true,
      gscSitemapInfo: {
        path: "https://example.com/sitemap.xml",
        lastSubmitted: "2026-09-01",
      },
    });
    // The GSC identifier must reach getSitemap UNMODIFIED - no trailing
    // slash added, since a domain property's identifier isn't a real URL.
    expect(getSitemap).toHaveBeenCalledWith("sc-domain:example.com", "https://example.com/sitemap.xml");
  });

  it("does not trailing-slash-normalize a GSC domain-property identifier", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`),
    });
    const getSitemap = vi.fn().mockResolvedValue(null);
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { gsc: { fetchSearchAnalytics: vi.fn(), getSitemap } },
    };

    const res = await sitemapReviewTask.steps[0]!.run(ctx as never, {
      siteUrl: "sc-domain:example.com",
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(res.siteUrl).toBe("sc-domain:example.com");
    expect(getSitemap.mock.calls[0]![0]).toBe("sc-domain:example.com");
  });

  it("handles fetch failure gracefully", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
    });

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const res = await sitemapReviewTask.steps[0]!.run(ctx as never, {
      siteUrl: "https://example.com",
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(res.fetchOk).toBe(false);
    expect(res.errorMessage).toBe("HTTP 404 Not Found");
  });
});

describe("sitemapReviewTask step 2 (write-findings)", () => {
  it("records findings for parse errors and missing GSC submission", async () => {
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

    const res = await sitemapReviewTask.steps[1]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-1",
      sitemapUrl: "https://example.com/sitemap.xml",
      fetchOk: true,
      parseOk: false,
      errorMessage: "Root element invalid",
      urlCount: 0,
      gscStatusChecked: true,
      gscSitemapInfo: null, // Not submitted
    });

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(values).toHaveBeenCalledWith(expect.objectContaining(
      {
        tenant_id: "t1",
        task_id: "sitemap-review",
        run_id: "run-1",
        finding_type: "sitemap_parse_error",
      }
    ));
    expect(res).toEqual({ findingsCount: 2 });
  });

  it("records zero findings if sitemap is valid and GSC info is clean", async () => {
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

    const res = await sitemapReviewTask.steps[1]!.run(ctx as never, {
      siteUrl: "https://example.com/",
      runId: "run-1",
      sitemapUrl: "https://example.com/sitemap.xml",
      fetchOk: true,
      parseOk: true,
      urlCount: 15,
      gscStatusChecked: true,
      gscSitemapInfo: { path: "https://example.com/sitemap.xml" },
    });

    expect(db.insertInto).not.toHaveBeenCalled();
    expect(res).toEqual({ findingsCount: 0 });
  });
});
