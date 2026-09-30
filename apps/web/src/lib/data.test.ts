import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchOverviewData } from "./data";
import { withTenant } from "@3eo/db";

vi.mock("@3eo/db", () => ({
  withTenant: vi.fn(),
}));

describe("fetchOverviewData", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("fetches overview data correctly", async () => {
    const mockDb = {} as any;
    const tenantId = "test-tenant-123";

    const findingsMock = [
      { id: "1", finding_type: "error", severity: "high", entity_url: null, task_id: "t1", pillar: "SEO", first_seen_at: new Date() }
    ];
    const metricsMock = [
      { id: 1, metric_key: "gsc_clicks", value: "100", period_date: "2023-01-01", observed_at: new Date() }
    ];
    const artifactsMock = [
      { id: "1", kind: "report", status: "pending", generated_at: new Date() }
    ];

    const mockTrx = {
      selectFrom: vi.fn().mockImplementation((table) => {
        if (table === "findings") {
          return {
            innerJoin: vi.fn().mockReturnThis(),
            select: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            orderBy: vi.fn().mockReturnThis(),
            limit: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue(findingsMock)
          };
        }
        if (table === "metrics") {
          return {
            select: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            orderBy: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue(metricsMock)
          };
        }
        if (table === "artifacts") {
          return {
            select: vi.fn().mockReturnThis(),
            orderBy: vi.fn().mockReturnThis(),
            limit: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue(artifactsMock)
          };
        }
        return {};
      })
    };

    (withTenant as any).mockImplementation(async (db: any, tid: string, cb: any) => {
      return cb(mockTrx);
    });

    const result = await fetchOverviewData(mockDb, tenantId);

    expect(result.findings).toEqual(findingsMock);
    expect(result.metrics).toEqual(metricsMock);
    expect(result.artifacts).toEqual(artifactsMock);
    expect(withTenant).toHaveBeenCalledWith(mockDb, tenantId, expect.any(Function));
  });
});
