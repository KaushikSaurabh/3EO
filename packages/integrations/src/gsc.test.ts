import { describe, it, expect, vi, beforeEach } from "vitest";

const query = vi.fn();
vi.mock("googleapis", () => ({
  google: {
    auth: { JWT: class {} },
    searchconsole: () => ({ searchanalytics: { query }, sitemaps: {}, urlInspection: { index: {} } }),
  },
}));

import { createGscClient } from "./gsc.js";
import { RateLimiter } from "./rate-limiter.js";

const client = () => createGscClient({ client_email: "sa@x.test", private_key: "k" }, new RateLimiter(1000, 1000));

describe("GscClient.fetchTopQueries", () => {
  beforeEach(() => query.mockReset());

  it("asks Search Console for the query dimension over the window, with a bounded row limit", async () => {
    query.mockResolvedValue({ data: { rows: [] } });
    await client().fetchTopQueries!("sc-domain:example.com", { startDate: "2026-11-01", endDate: "2026-11-28" }, 250);
    expect(query).toHaveBeenCalledWith({
      siteUrl: "sc-domain:example.com",
      requestBody: { startDate: "2026-11-01", endDate: "2026-11-28", dimensions: ["query"], rowLimit: 250 },
    });
  });

  it("clamps the row limit to 1..1000", async () => {
    query.mockResolvedValue({ data: {} });
    await client().fetchTopQueries!("s", { startDate: "a", endDate: "b" }, 999999);
    expect(query.mock.calls[0]![0].requestBody.rowLimit).toBe(1000);
    await client().fetchTopQueries!("s", { startDate: "a", endDate: "b" }, 0);
    expect(query.mock.calls[1]![0].requestBody.rowLimit).toBe(1);
  });

  it("maps rows, defaults missing numbers to 0, and drops rows without a usable query", async () => {
    query.mockResolvedValue({
      data: {
        rows: [
          { keys: ["nirf ranking"], clicks: 3, impressions: 120, ctr: 0.025, position: 9.4 },
          { keys: ["  "], clicks: 1, impressions: 1 },
          { keys: [], clicks: 1 },
          { clicks: 5 },
          { keys: ["bare query"] },
        ],
      },
    });
    expect(await client().fetchTopQueries!("s", { startDate: "a", endDate: "b" })).toEqual([
      { query: "nirf ranking", clicks: 3, impressions: 120, ctr: 0.025, position: 9.4 },
      { query: "bare query", clicks: 0, impressions: 0, ctr: 0, position: 0 },
    ]);
  });

  it("returns an empty list when Search Console has no data", async () => {
    query.mockResolvedValue({ data: {} });
    expect(await client().fetchTopQueries!("s", { startDate: "a", endDate: "b" })).toEqual([]);
  });

  it("asks for the top pages of a window and maps them like the top searches", async () => {
    query.mockResolvedValue({ data: { rows: [{ keys: ["https://example.com/a"], clicks: 4, impressions: 90, ctr: 0.044, position: 6.1 }, { keys: [" "], clicks: 1 }, { keys: ["https://example.com/b"] }] } });
    const pages = await client().fetchTopPages!("sc-domain:example.com", { startDate: "2026-11-09", endDate: "2026-12-06" }, 50);
    expect(query).toHaveBeenCalledWith({ siteUrl: "sc-domain:example.com", requestBody: { startDate: "2026-11-09", endDate: "2026-12-06", dimensions: ["page"], rowLimit: 50 } });
    expect(pages).toEqual([
      { page: "https://example.com/a", clicks: 4, impressions: 90, ctr: 0.044, position: 6.1 },
      { page: "https://example.com/b", clicks: 0, impressions: 0, ctr: 0, position: 0 },
    ]);
  });
});
