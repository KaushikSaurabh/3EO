import { RateLimiter } from "./rate-limiter.js";
import type { CruxClient, PsiMetrics } from "@3eo/tasks";

/**
 * Creates an authenticated fetch wrapper around Google Chrome UX Report API.
 * Authenticated via single API key, routed through RateLimiter.
 */
export function createCruxClient(
  apiKey: string,
  limiter: RateLimiter = new RateLimiter(1, 1),
  fetchFn: typeof fetch = globalThis.fetch
): CruxClient {
  return {
    async queryRecord(
      url: string,
      formFactor?: "PHONE" | "DESKTOP" | "TABLET"
    ): Promise<PsiMetrics | null> {
      await limiter.acquire();

      const endpoint = new URL("https://chromeuxreport.googleapis.com/v1/records:queryRecord");
      endpoint.searchParams.set("key", apiKey);

      const body: Record<string, unknown> = { url };
      if (formFactor) {
        body.formFactor = formFactor;
      }

      const res = await fetchFn(endpoint.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.status === 404) {
        return null;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `CrUX API failed (${res.status}): ${errText}`
        );
      }

      const data = await res.json();
      const metricsRecord = data?.record?.metrics;

      if (!metricsRecord) {
        return null;
      }

      let lcp: number | null = metricsRecord.largest_contentful_paint?.percentiles?.p75 ?? null;

      let cls: number | null = null;
      const clsP75 = metricsRecord.cumulative_layout_shift?.percentiles?.p75;
      if (typeof clsP75 === "number") {
          // CrUX API typically returns CLS in string like "0.08" but in JSON it might be 0.08 or 8.
          cls = clsP75 > 1 ? clsP75 / 100 : clsP75;
      }

      const inp: number | null = metricsRecord.interaction_to_next_paint?.percentiles?.p75 ?? null;
      // CrUX API doesn't report first_input_delay as a metric (FID was
      // retired in favor of INP) - always null here, same as PsiMetrics.fid
      // is only ever populated from PSI's own lab-data fallback.
      const fid: number | null = null;

      return {
        performanceScore: null,
        lcp,
        cls,
        inp,
        fid,
        source: "field",
      };
    },
  };
}
