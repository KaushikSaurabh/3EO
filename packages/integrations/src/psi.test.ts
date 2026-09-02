import { describe, it, expect, vi } from "vitest";
import { createPsiClient, parsePsiResponse } from "./psi.js";
import { RateLimiter } from "./rate-limiter.js";

describe("parsePsiResponse", () => {
  it("extracts field metrics (CrUX) when available", () => {
    const rawResponse = {
      loadingExperience: {
        metrics: {
          LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2100 },
          CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 8 }, // 8 means 0.08
          INTERACTION_TO_NEXT_PAINT: { percentile: 120 },
          FIRST_INPUT_DELAY_MS: { percentile: 15 },
        },
      },
      lighthouseResult: {
        categories: {
          performance: { score: 0.95 },
        },
      },
    };

    const res = parsePsiResponse(rawResponse, "https://example.com", "mobile");

    expect(res).toEqual({
      strategy: "mobile",
      url: "https://example.com",
      metrics: {
        performanceScore: 95,
        lcp: 2100,
        cls: 0.08,
        inp: 120,
        fid: 15,
        source: "field",
      },
    });
  });

  it("handles float CLS in field data directly if <= 1", () => {
    const rawResponse = {
      loadingExperience: {
        metrics: {
          CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 0.05 },
        },
      },
      lighthouseResult: {
        categories: { performance: { score: 0.8 } },
      },
    };

    const res = parsePsiResponse(rawResponse, "https://example.com", "desktop");
    expect(res.metrics.cls).toBe(0.05);
    expect(res.metrics.source).toBe("field");
  });

  it("falls back to lab data when field data is unavailable", () => {
    const rawResponse = {
      lighthouseResult: {
        categories: {
          performance: { score: 0.72 },
        },
        audits: {
          "largest-contentful-paint": { numericValue: 3400 },
          "cumulative-layout-shift": { numericValue: 0.15 },
          "total-blocking-time": { numericValue: 250 },
          "max-potential-fid": { numericValue: 80 },
        },
      },
    };

    const res = parsePsiResponse(rawResponse, "https://example.com", "mobile");

    expect(res).toEqual({
      strategy: "mobile",
      url: "https://example.com",
      metrics: {
        performanceScore: 72,
        lcp: 3400,
        cls: 0.15,
        inp: 250,
        fid: 80,
        source: "lab",
      },
    });
  });
});

describe("createPsiClient", () => {
  it("fetches PSI API with expected URL params and category", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lighthouseResult: {
          categories: { performance: { score: 0.9 } },
        },
      }),
    });

    const client = createPsiClient("test-api-key", new RateLimiter(10, 10), mockFetch as any);
    const res = await client.runPageSpeed("https://example.com", "desktop");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(mockFetch.mock.calls[0][0]);
    expect(calledUrl.origin + calledUrl.pathname).toBe(
      "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"
    );
    expect(calledUrl.searchParams.get("url")).toBe("https://example.com");
    expect(calledUrl.searchParams.get("key")).toBe("test-api-key");
    expect(calledUrl.searchParams.get("strategy")).toBe("desktop");
    expect(calledUrl.searchParams.getAll("category")).toContain("PERFORMANCE");

    expect(res.metrics.performanceScore).toBe(90);
  });

  it("exercises rate limiter waiting behavior across calls", async () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(1, 1, () => clock.t); // 1 token max, 1 token/sec

    const mockFetch = vi.fn().mockImplementation(async () => ({
      ok: true,
      json: async () => ({
        lighthouseResult: { categories: { performance: { score: 0.88 } } },
      }),
    }));

    const client = createPsiClient("key", limiter, mockFetch as any);

    const call1 = client.runPageSpeed("https://example.com", "mobile");
    clock.t += 1000; // advance time so second acquire succeeds
    const call2 = client.runPageSpeed("https://example.com", "desktop");

    await Promise.all([call1, call2]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("throws clear error on HTTP failure", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "API key invalid",
    });

    const client = createPsiClient("bad-key", new RateLimiter(10, 10), mockFetch as any);
    await expect(
      client.runPageSpeed("https://example.com", "mobile")
    ).rejects.toThrow(/PageSpeed Insights API failed \(403\): API key invalid/);
  });
});
