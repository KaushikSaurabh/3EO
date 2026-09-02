import { RateLimiter } from "./rate-limiter.js";
import type { PsiClient, PsiResult, PsiMetrics } from "@3eo/tasks";

/**
 * Helper to parse raw PSI API JSON into clean PsiMetrics.
 */
export function parsePsiResponse(
  data: any,
  url: string,
  strategy: "mobile" | "desktop"
): PsiResult {
  const perfScoreRaw = data?.lighthouseResult?.categories?.performance?.score;
  const performanceScore =
    typeof perfScoreRaw === "number" ? Math.round(perfScoreRaw * 100) : null;

  const loadingMetrics = data?.loadingExperience?.metrics;
  const hasFieldData =
    loadingMetrics &&
    (loadingMetrics.LARGEST_CONTENTFUL_PAINT_MS ||
      loadingMetrics.CUMULATIVE_LAYOUT_SHIFT_SCORE ||
      loadingMetrics.INTERACTION_TO_NEXT_PAINT ||
      loadingMetrics.FIRST_INPUT_DELAY_MS);

  if (hasFieldData) {
    const lcp = loadingMetrics.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? null;

    let cls: number | null = null;
    const clsPercentile = loadingMetrics.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
    if (typeof clsPercentile === "number") {
      cls = clsPercentile > 1 ? clsPercentile / 100 : clsPercentile;
    }

    const inp = loadingMetrics.INTERACTION_TO_NEXT_PAINT?.percentile ?? null;
    const fid = loadingMetrics.FIRST_INPUT_DELAY_MS?.percentile ?? null;

    const metrics: PsiMetrics = {
      performanceScore,
      lcp,
      cls,
      inp,
      fid,
      source: "field",
    };

    return { strategy, url, metrics };
  }

  // Fallback to lab data from lighthouseResult
  const audits = data?.lighthouseResult?.audits ?? {};
  const lcp = audits["largest-contentful-paint"]?.numericValue ?? null;
  const cls = audits["cumulative-layout-shift"]?.numericValue ?? null;
  const fid = audits["max-potential-fid"]?.numericValue ?? null;
  const inp = audits["total-blocking-time"]?.numericValue ?? null; // TBT as lab surrogate for responsiveness if INP not measured in lab

  const metrics: PsiMetrics = {
    performanceScore,
    lcp,
    cls,
    inp,
    fid,
    source: "lab",
  };

  return { strategy, url, metrics };
}

/**
 * Creates a authenticated fetch wrapper around Google PageSpeed Insights API v5.
 * Authenticated via single API key, routed through RateLimiter (~1 req/s).
 */
export function createPsiClient(
  apiKey: string,
  limiter: RateLimiter = new RateLimiter(1, 1),
  fetchFn: typeof fetch = globalThis.fetch
): PsiClient {
  return {
    async runPageSpeed(
      url: string,
      strategy: "mobile" | "desktop" = "mobile"
    ): Promise<PsiResult> {
      await limiter.acquire();
      const endpoint = new URL(
        "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"
      );
      endpoint.searchParams.set("url", url);
      endpoint.searchParams.set("key", apiKey);
      endpoint.searchParams.set("strategy", strategy);
      endpoint.searchParams.append("category", "PERFORMANCE");

      const res = await fetchFn(endpoint.toString());
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `PageSpeed Insights API failed (${res.status}): ${errText}`
        );
      }

      const data = await res.json();
      return parsePsiResponse(data, url, strategy);
    },
  };
}
