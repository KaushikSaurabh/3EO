import { describe, it, expect } from "vitest";
import {
  calculatePrecedingPeriod,
  composeMonthlyReport,
  monthlyReportTask,
} from "./index.js";
import type { StepContext } from "../types.js";

describe("monthlyReportTask pure composition logic", () => {
  it("calculates preceding period correctly for a 30-day window", () => {
    const prev = calculatePrecedingPeriod("2026-08-01", "2026-08-30");
    expect(prev.end).toBe("2026-07-31");
    expect(prev.start).toBe("2026-07-02");
  });

  it("aggregates metrics and computes deltas and headline numbers", () => {
    const currentRows = [
      { metric_key: "gsc_clicks", value: "100" },
      { metric_key: "gsc_clicks", value: "150" },
      { metric_key: "gsc_position", value: "12.0" },
      { metric_key: "gsc_position", value: "10.0" },
    ];
    const previousRows = [
      { metric_key: "gsc_clicks", value: "200" },
      { metric_key: "gsc_position", value: "15.0" },
    ];

    const report = composeMonthlyReport(
      currentRows,
      previousRows,
      "2026-08-01",
      "2026-08-30"
    );

    expect(report.period).toEqual({ start: "2026-08-01", end: "2026-08-30" });
    expect(report.headline.totalMetricsTracked).toBe(2);

    const clicks = report.metrics.find((m) => m.metricKey === "gsc_clicks");
    expect(clicks).toBeDefined();
    expect(clicks?.currentValue).toBe(250);
    expect(clicks?.previousValue).toBe(200);
    expect(clicks?.absoluteDelta).toBe(50);
    expect(clicks?.percentageDelta).toBe(25);

    const position = report.metrics.find((m) => m.metricKey === "gsc_position");
    expect(position).toBeDefined();
    expect(position?.currentValue).toBe(11); // avg of 12 and 10
    expect(position?.previousValue).toBe(15);
    expect(position?.absoluteDelta).toBe(-4); // position improved (decreased)

    // clicks increased (+1 improved) & position decreased (-1 improved) -> 2 improved
    expect(report.headline.improvedMetricsCount).toBe(2);
    expect(report.headline.declinedMetricsCount).toBe(0);
  });

  it("handles empty metrics gracefully", () => {
    const report = composeMonthlyReport([], [], "2026-08-01", "2026-08-30");
    expect(report.metrics).toHaveLength(0);
    expect(report.headline.totalMetricsTracked).toBe(0);
  });
});

describe("monthlyReportTask step structure", () => {
  it("has taskId 'monthly-report' and compose_and_write step", () => {
    expect(monthlyReportTask.taskId).toBe("monthly-report");
    expect(monthlyReportTask.steps).toHaveLength(1);
    expect(monthlyReportTask.steps[0]?.name).toBe("compose_and_write");
  });
});
