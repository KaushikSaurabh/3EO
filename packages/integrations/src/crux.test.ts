import { describe, it, expect, vi } from "vitest";
import { createCruxClient } from "./crux.js";
import { RateLimiter } from "./rate-limiter.js";

describe("createCruxClient", () => {
  it("fetches CrUX API with expected URL, method, headers and body", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        record: {
          metrics: {
            largest_contentful_paint: { percentiles: { p75: 2200 } },
            cumulative_layout_shift: { percentiles: { p75: 0.04 } }, // float CLS <= 1
            interaction_to_next_paint: { percentiles: { p75: 110 } },
          },
        },
      }),
    });

    const client = createCruxClient("test-api-key", new RateLimiter(10, 10), mockFetch as any);
    const res = await client.queryRecord("https://example.com", "PHONE");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, options] = mockFetch.mock.calls[0];
    const parsedUrl = new URL(calledUrl);

    expect(parsedUrl.origin + parsedUrl.pathname).toBe(
      "https://chromeuxreport.googleapis.com/v1/records:queryRecord"
    );
    expect(parsedUrl.searchParams.get("key")).toBe("test-api-key");

    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(options.body)).toEqual({
      url: "https://example.com",
      formFactor: "PHONE",
    });

    expect(res).toEqual({
      performanceScore: null,
      lcp: 2200,
      cls: 0.04,
      inp: 110,
      // CrUX doesn't report FID (retired in favor of INP) - always null.
      fid: null,
      source: "field",
    });
  });

  it("handles float CLS in CrUX API returned as 1-100", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        record: {
          metrics: {
            cumulative_layout_shift: { percentiles: { p75: 8 } },
          },
        },
      }),
    });

    const client = createCruxClient("test-api-key", new RateLimiter(10, 10), mockFetch as any);
    const res = await client.queryRecord("https://example.com");

    expect(res?.cls).toBe(0.08);
  });

  it("returns null if response is 404 (Not Found / no data)", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });

    const client = createCruxClient("test-api-key", new RateLimiter(10, 10), mockFetch as any);
    const res = await client.queryRecord("https://example.com");

    expect(res).toBeNull();
  });

  it("throws clear error on HTTP failure other than 404", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "API key invalid",
    });

    const client = createCruxClient("bad-key", new RateLimiter(10, 10), mockFetch as any);

    await expect(
      client.queryRecord("https://example.com")
    ).rejects.toThrow(/CrUX API failed \(403\): API key invalid/);
  });
});
