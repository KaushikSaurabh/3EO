import { describe, expect, it } from "vitest";
import { formatMetric, prepareTrend } from "./metric-trend";

describe("recorded metric trends", () => {
  it("does not turn an empty series into a zero score", () => {
    expect(prepareTrend([], "score")).toBeNull();
  });

  it("sorts newest-first numeric strings chronologically and retains zero", () => {
    const trend = prepareTrend([
      { period_date: "2026-10-02", value: "3.000000" },
      { period_date: "2026-10-01", value: "0.000000" },
    ], "number")!;
    expect(trend.points.map((point) => point.value)).toEqual([0, 3]);
    expect(trend.points[0].x).toBeLessThan(trend.points[1].x);
    expect(trend.path.match(/L/g)).toHaveLength(1);
  });

  it("does not draw a continuous line across missing days", () => {
    const trend = prepareTrend([
      { period_date: "2026-10-04", value: "1" },
      { period_date: "2026-10-02", value: "2" },
      { period_date: "2026-10-01", value: "0" },
    ], "number")!;
    expect(trend.path.match(/M/g)).toHaveLength(2);
    expect(trend.path.match(/L/g)).toHaveLength(1);
    expect(trend.points[1].x - trend.points[0].x).toBeCloseTo(
      (trend.points[2].x - trend.points[1].x) / 2,
    );
  });

  it("renders a single zero observation without an invented trend", () => {
    const trend = prepareTrend([{ period_date: "2026-10-01", value: "0" }], "number")!;
    expect(trend.path).not.toContain("L");
    expect(trend.points[0].x).toBe(303);
    expect(trend.points[0].y).toBe(178);
  });

  it("keeps same-date observations separate without joining unidentified series", () => {
    const trend = prepareTrend([
      { period_date: "2026-10-02", value: "1" },
      { period_date: "2026-10-01", value: "2" },
      { period_date: "2026-10-01", value: "3" },
    ], "number")!;
    expect(trend.ambiguousDates).toBe(true);
    expect(trend.points).toHaveLength(3);
    expect(trend.path).not.toContain("L");
  });

  it("shows health scores on a 0–100 scale and formats fractional rates as percentages", () => {
    expect(prepareTrend([{ period_date: "2026-10-01", value: "50" }], "score")!.max).toBe(100);
    expect(formatMetric(0.05, "percent")).toBe("5%");
    expect(formatMetric(0, "number")).toBe("0");
  });

  it("does not hide invalid stored values or dates as an empty/zero result", () => {
    expect(() => prepareTrend([{ period_date: "2026-10-01", value: "invalid" }], "number")).toThrow();
    expect(() => prepareTrend([{ period_date: "2026-02-30", value: "1" }], "number")).toThrow();
  });

  it("preserves raw CWV milliseconds and unitless CLS instead of using percentages", () => {
    expect(formatMetric(5700, "number", false, "ms")).toBe("5,700 ms");
    expect(formatMetric(0.125, "number")).toBe("0.125");
    expect(prepareTrend([{ period_date: "2026-10-01", value: "5700" }], "number")!.max).toBe(5700);
    expect(prepareTrend([{ period_date: "2026-10-01", value: "0.125" }], "number")!.max).toBe(1);
  });
});
