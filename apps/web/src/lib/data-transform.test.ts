import { describe, it, expect } from "vitest";
import { transformMetricsForChart } from "./data-transform";

describe("transformMetricsForChart", () => {
  it("transforms database metrics to chart data format", () => {
    const dbMetrics = [
      { period_date: "2024-01-01T00:00:00.000Z", value: "150" },
      { period_date: "2024-01-02T00:00:00.000Z", value: "200" },
    ];

    const result = transformMetricsForChart(dbMetrics);

    expect(result).toHaveLength(2);
    expect(result[0].date).toBe(new Date("2024-01-01T00:00:00.000Z").toLocaleDateString());
    expect(result[0].Clicks).toBe(150);
    expect(result[1].date).toBe(new Date("2024-01-02T00:00:00.000Z").toLocaleDateString());
    expect(result[1].Clicks).toBe(200);
  });

  it("handles empty values gracefully", () => {
    const dbMetrics = [
      { period_date: "2024-01-01T00:00:00.000Z", value: "" },
      { period_date: "2024-01-02T00:00:00.000Z", value: "NaN" },
    ];

    const result = transformMetricsForChart(dbMetrics);

    expect(result[0].Clicks).toBe(0);
    expect(result[1].Clicks).toBe(0);
  });
});