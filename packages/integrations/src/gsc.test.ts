import { describe, it, expect, vi, beforeEach } from "vitest";
import { createGscClient } from "./gsc.js";
import { RateLimiter } from "./rate-limiter.js";

// Mock googleapis
vi.mock("googleapis", () => {
  const query = vi.fn();
  const get = vi.fn();
  const inspect = vi.fn();

  return {
    google: {
      auth: {
        JWT: class {
          constructor() {}
        },
      },
      searchconsole: vi.fn(() => ({
        searchanalytics: {
          query,
        },
        sitemaps: {
          get,
        },
        urlInspection: {
          index: {
            inspect,
          },
        },
      })),
    },
  };
});

import { google } from "googleapis";

describe("createGscClient", () => {
  let searchconsoleMock: any;
  let limiter: RateLimiter;

  beforeEach(() => {
    vi.clearAllMocks();

    // We need to get the mocked instances
    searchconsoleMock = (google.searchconsole as any)();

    limiter = new RateLimiter(10, 1000); // fast for tests
  });

  it("fetchTopQueries maps the response correctly", async () => {
    searchconsoleMock.searchanalytics.query.mockResolvedValueOnce({
      data: {
        rows: [
          { keys: ["what is technical seo"], clicks: 50, impressions: 1000, ctr: 0.05, position: 2.5 },
          { keys: ["core web vitals"], clicks: 30, impressions: 800, ctr: 0.0375, position: 5.1 },
        ],
      },
    });

    const client = createGscClient({ client_email: "test@test.com", private_key: "key" }, limiter);

    // Override the mocked instance because the factory creates it anew, but our vi.mock
    // returns the same object each time since we mocked the factory function.

    const result = await client.fetchTopQueries!("https://example.com", { startDate: "2026-01-01", endDate: "2026-01-31" }, 5);

    expect(searchconsoleMock.searchanalytics.query).toHaveBeenCalledWith({
      siteUrl: "https://example.com",
      requestBody: {
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        dimensions: ["query"],
        rowLimit: 5,
      },
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      query: "what is technical seo",
      clicks: 50,
      impressions: 1000,
      ctr: 0.05,
      position: 2.5,
    });
    expect(result[1]).toEqual({
      query: "core web vitals",
      clicks: 30,
      impressions: 800,
      ctr: 0.0375,
      position: 5.1,
    });
  });

  it("fetchTopQueries handles empty response safely", async () => {
    searchconsoleMock.searchanalytics.query.mockResolvedValueOnce({
      data: {}, // no rows
    });

    const client = createGscClient({ client_email: "test@test.com", private_key: "key" }, limiter);
    const result = await client.fetchTopQueries!("https://example.com", { startDate: "2026-01-01", endDate: "2026-01-31" }, 5);

    expect(result).toEqual([]);
  });
});
