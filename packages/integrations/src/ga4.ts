import { BetaAnalyticsDataClient } from "@google-analytics/data";
import { RateLimiter } from "./rate-limiter.js";
import type { Ga4Client, Ga4ReportRow } from "@3eo/tasks";

/**
 * Real GA4 Data API client, authenticated via a service account
 * (PRD.md §4/§6) — NOT OAuth. The service account is added as a Viewer on
 * each client's GA4 property directly; there is no consent screen and no
 * refresh-token expiry, which is the whole point (a Testing-mode OAuth
 * grant expires every 7 days — see PRD.md §8).
 */
export function createGa4Client(
  serviceAccountKey: { client_email: string; private_key: string },
  limiter: RateLimiter = new RateLimiter(1, 1) // ~1 req/s matches GSC/PSI discipline
): Ga4Client {
  const analyticsDataClient = new BetaAnalyticsDataClient({
    credentials: {
      client_email: serviceAccountKey.client_email,
      private_key: serviceAccountKey.private_key,
    },
  });

  return {
    async fetchAnalytics(propertyId, range): Promise<Ga4ReportRow[]> {
      await limiter.acquire();
      const formattedProperty = propertyId.startsWith("properties/")
        ? propertyId
        : `properties/${propertyId}`;

      const [response] = await analyticsDataClient.runReport({
        property: formattedProperty,
        dateRanges: [
          {
            startDate: range.startDate,
            endDate: range.endDate,
          },
        ],
        dimensions: [{ name: "date" }],
        metrics: [
          { name: "sessions" },
          { name: "activeUsers" },
          { name: "conversions" },
          { name: "engagementRate" },
        ],
      });

      const rows = response.rows ?? [];
      return rows.map((r) => {
        const dateStr = r.dimensionValues?.[0]?.value ?? "";
        const sessions = Number(r.metricValues?.[0]?.value ?? 0);
        const activeUsers = Number(r.metricValues?.[1]?.value ?? 0);
        const conversions = Number(r.metricValues?.[2]?.value ?? 0);
        const engagementRate = Number(r.metricValues?.[3]?.value ?? 0);

        return {
          date: dateStr,
          sessions,
          activeUsers,
          conversions,
          engagementRate,
        };
      });
    },
  };
}
