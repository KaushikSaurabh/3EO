import { google } from "googleapis";
import { RateLimiter } from "./rate-limiter.js";
import type {
  GscClient,
  GscPageRow,
  GscQueryRow,
  GscSearchAnalyticsRow,
  GscSitemapInfo,
  GscUrlInspectionResult,
} from "@3eo/tasks";

/**
 * Real Google Search Console client, authenticated via a service account
 * (PRD.md §4/§6) — NOT OAuth. The service account is added as a Viewer on
 * each client's GSC property in Google Search Console directly; there is
 * no consent screen and no refresh-token expiry, which is the whole point
 * (a Testing-mode OAuth grant expires every 7 days — see PRD.md §8).
 */
export function createGscClient(
  serviceAccountKey: { client_email: string; private_key: string },
  limiter: RateLimiter = new RateLimiter(1, 1) // ~1 req/s, matches PSI's practical ceiling; GSC's own quota is more generous but shares this module's discipline
): GscClient {
  const auth = new google.auth.JWT({
    email: serviceAccountKey.client_email,
    key: serviceAccountKey.private_key,
    scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
  });
  const searchconsole = google.searchconsole({ version: "v1", auth });

  return {
    async fetchSearchAnalytics(siteUrl, range): Promise<GscSearchAnalyticsRow[]> {
      await limiter.acquire();
      const res = await searchconsole.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate: range.startDate,
          endDate: range.endDate,
          dimensions: ["date"],
        },
      });
      const rows = res.data.rows ?? [];
      return rows.map((r) => ({
        date: r.keys?.[0] ?? "",
        clicks: r.clicks ?? 0,
        impressions: r.impressions ?? 0,
        ctr: r.ctr ?? 0,
        position: r.position ?? 0,
      }));
    },

    async fetchTopQueries(siteUrl, range, limit = 250): Promise<GscQueryRow[]> {
      await limiter.acquire();
      const res = await searchconsole.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate: range.startDate,
          endDate: range.endDate,
          dimensions: ["query"],
          // The API returns rows ordered by clicks; the cap is what bounds the response size.
          rowLimit: Math.max(1, Math.min(limit, 1000)),
        },
      });
      return (res.data.rows ?? [])
        .filter((r) => typeof r.keys?.[0] === "string" && r.keys[0].trim() !== "")
        .map((r) => ({
          query: r.keys![0]!,
          clicks: r.clicks ?? 0,
          impressions: r.impressions ?? 0,
          ctr: r.ctr ?? 0,
          position: r.position ?? 0,
        }));
    },

    async fetchTopPages(siteUrl, range, limit = 250): Promise<GscPageRow[]> {
      await limiter.acquire();
      const res = await searchconsole.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate: range.startDate,
          endDate: range.endDate,
          dimensions: ["page"],
          rowLimit: Math.max(1, Math.min(limit, 1000)),
        },
      });
      return (res.data.rows ?? [])
        .filter((r) => typeof r.keys?.[0] === "string" && r.keys[0].trim() !== "")
        .map((r) => ({
          page: r.keys![0]!,
          clicks: r.clicks ?? 0,
          impressions: r.impressions ?? 0,
          ctr: r.ctr ?? 0,
          position: r.position ?? 0,
        }));
    },

    async getSitemap(siteUrl: string, feedpath: string): Promise<GscSitemapInfo | null> {
      await limiter.acquire();
      try {
        const res = await searchconsole.sitemaps.get({
          siteUrl,
          feedpath,
        });
        if (!res.data) return null;
        return {
          path: res.data.path ?? feedpath,
          lastSubmitted: res.data.lastSubmitted ?? undefined,
          isPending: res.data.isPending ?? undefined,
          isSitemapsIndex: res.data.isSitemapsIndex ?? undefined,
          type: res.data.type ?? undefined,
          lastDownloaded: res.data.lastDownloaded ?? undefined,
          warnings: res.data.warnings ? String(res.data.warnings) : undefined,
          errors: res.data.errors ? String(res.data.errors) : undefined,
        };
      } catch (err: unknown) {
        // If 404 / not found in GSC, return null
        if (typeof err === "object" && err !== null && "status" in err && (err as { status?: number }).status === 404) {
          return null;
        }
        throw err;
      }
    },

    async inspectUrl(siteUrl: string, inspectionUrl: string): Promise<GscUrlInspectionResult> {
      await limiter.acquire();
      const res = await searchconsole.urlInspection.index.inspect({
        requestBody: {
          siteUrl,
          inspectionUrl,
        },
      });
      const result = res.data.inspectionResult;
      const indexStatus = result?.indexStatusResult;
      const mobileUsability = result?.mobileUsabilityResult;
      const richResults = result?.richResultsResult;

      return {
        inspectionUrl,
        verdict: indexStatus?.verdict ?? undefined,
        coverageState: indexStatus?.coverageState ?? undefined,
        indexingState: indexStatus?.indexingState ?? undefined,
        robotsTxtState: indexStatus?.robotsTxtState ?? undefined,
        pageFetchState: indexStatus?.pageFetchState ?? undefined,
        userCanonical: indexStatus?.userCanonical ?? undefined,
        googleCanonical: indexStatus?.googleCanonical ?? undefined,
        lastCrawlTime: indexStatus?.lastCrawlTime ?? undefined,
        mobileUsabilityVerdict: mobileUsability?.verdict ?? undefined,
        mobileUsabilityIssues: mobileUsability?.issues?.map((i) => ({
          issueType: i.issueType ?? undefined,
          severity: i.severity ?? undefined,
          message: i.message ?? undefined,
        })),
        richResultsVerdict: richResults?.verdict ?? undefined,
      };
    },
  };
}
