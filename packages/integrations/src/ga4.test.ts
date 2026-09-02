import { describe, it, expect, vi } from "vitest";
import { createGa4Client } from "./ga4.js";
import { RateLimiter } from "./rate-limiter.js";

const runReportMock = vi.fn();

vi.mock("@google-analytics/data", () => {
  return {
    BetaAnalyticsDataClient: vi.fn().mockImplementation(function (this: { runReport: typeof runReportMock }) {
      this.runReport = runReportMock;
    }),
  };
});

describe("createGa4Client", () => {
  it("formats property name correctly and parses runReport response into Ga4ReportRow array", async () => {
    runReportMock.mockResolvedValue([
      {
        rows: [
          {
            dimensionValues: [{ value: "20260901" }],
            metricValues: [
              { value: "120" },
              { value: "95" },
              { value: "4" },
              { value: "0.68" },
            ],
          },
        ],
      },
    ]);

    const limiter = new RateLimiter(10, 10);
    const client = createGa4Client(
      { client_email: "test@example.com", private_key: "dummy" },
      limiter
    );

    const rows = await client.fetchAnalytics("12345678", {
      startDate: "2026-08-31",
      endDate: "2026-09-01",
    });

    expect(runReportMock).toHaveBeenCalledWith({
      property: "properties/12345678",
      dateRanges: [{ startDate: "2026-08-31", endDate: "2026-09-01" }],
      dimensions: [{ name: "date" }],
      metrics: [
        { name: "sessions" },
        { name: "activeUsers" },
        { name: "conversions" },
        { name: "engagementRate" },
      ],
    });

    expect(rows).toEqual([
      {
        date: "20260901",
        sessions: 120,
        activeUsers: 95,
        conversions: 4,
        engagementRate: 0.68,
      },
    ]);
  });
});
