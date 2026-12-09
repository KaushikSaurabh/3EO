import { describe, it, expect } from "vitest";
import {
  calculatePrecedingPeriod,
  composeMonthlyReport,
  monthlyReportTask,
  type MetricRow,
  type MonthlyReportContent,
} from "./index.js";

const P = ["2026-11-01", "2026-11-30"] as const;
const row = (metric_key: string, value: number, period_date: string, dimensions?: unknown): MetricRow => ({ metric_key, value, period_date, dimensions });
const find = (r: MonthlyReportContent, key: string, dimension: string | null = null) =>
  r.sections.flatMap((s) => s.metrics).find((m) => m.key === key && m.dimension === dimension);

describe("calculatePrecedingPeriod", () => {
  it("calculates the preceding period for a 30-day window", () => {
    const prev = calculatePrecedingPeriod("2026-08-01", "2026-08-30");
    expect(prev.end).toBe("2026-07-31");
    expect(prev.start).toBe("2026-07-02");
  });
});

describe("composeMonthlyReport: every metric is reduced the way its meaning requires", () => {
  it("adds up flows (clicks, impressions, visits)", () => {
    const r = composeMonthlyReport(
      [row("gsc_clicks", 1, "2026-11-02"), row("gsc_clicks", 2, "2026-11-03"), row("ga4_sessions", 1, "2026-11-02"), row("ga4_sessions", 1, "2026-11-04")],
      [row("gsc_clicks", 2, "2026-10-05"), row("ga4_sessions", 3, "2026-10-05")], ...P);
    expect(find(r, "gsc_clicks")).toMatchObject({ current: 3, previous: 2, delta: 1, percentDelta: 50, direction: "better" });
    expect(find(r, "ga4_sessions")).toMatchObject({ current: 2, previous: 3, direction: "worse" });
  });

  it("derives click-through rate from the totals, as a percent, not by summing daily rates", () => {
    const r = composeMonthlyReport(
      [row("gsc_clicks", 3, "2026-11-02"), row("gsc_impressions", 300, "2026-11-02"), row("gsc_ctr", 0.5, "2026-11-02")],
      [row("gsc_clicks", 2, "2026-10-02"), row("gsc_impressions", 200, "2026-10-02")], ...P);
    expect(find(r, "gsc_ctr")).toMatchObject({ current: 1, previous: 1, unit: "percent", direction: "flat" });
  });

  it("averages Google position weighted by impressions and ignores days with no impressions (stored as 0)", () => {
    const r = composeMonthlyReport(
      [
        row("gsc_impressions", 100, "2026-11-02"), row("gsc_position", 10, "2026-11-02"),
        row("gsc_impressions", 300, "2026-11-03"), row("gsc_position", 20, "2026-11-03"),
        row("gsc_impressions", 0, "2026-11-04"), row("gsc_position", 0, "2026-11-04"), // no data day
      ],
      [row("gsc_impressions", 100, "2026-10-02"), row("gsc_position", 25, "2026-10-02")], ...P);
    const pos = find(r, "gsc_position")!;
    expect(pos.current).toBe(17.5); // (10*100 + 20*300) / 400, NOT (10+20+0)/3
    expect(pos.previous).toBe(25);
    expect(pos.direction).toBe("better"); // lower is better
  });

  it("AVERAGES speed per device instead of summing days (the old report showed 213,414 ms)", () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const cur = days.flatMap((d) => [row("psi_lcp", 2400, d, { strategy: "mobile" }), row("psi_lcp", 1200, d, { strategy: "desktop" })]);
    const r = composeMonthlyReport(cur, [], ...P);
    expect(find(r, "psi_lcp", "mobile")?.current).toBe(2400);
    expect(find(r, "psi_lcp", "desktop")?.current).toBe(1200);
    expect(find(r, "psi_lcp", "mobile")?.unit).toBe("ms");
  });

  it("takes the newest reading for snapshots instead of summing them across days", () => {
    const r = composeMonthlyReport(
      [row("health_score_overall", 60, "2026-11-05"), row("health_score_overall", 72, "2026-11-20")],
      [row("health_score_overall", 50, "2026-10-20")], ...P);
    expect(find(r, "health_score_overall")).toMatchObject({ current: 72, previous: 50, direction: "better" });
  });

  it("shows engagement rate as a percent", () => {
    const r = composeMonthlyReport([row("ga4_engagement_rate", 0.5, "2026-11-02"), row("ga4_engagement_rate", 0.7, "2026-11-03")], [], ...P);
    expect(find(r, "ga4_engagement_rate")?.current).toBe(60);
  });

  it("splits keyword volume per keyword (newest reading each), top five only", () => {
    const rows = ["a", "b", "c", "d", "e", "f"].map((k, i) => row("keyword_search_volume", (i + 1) * 100, "2026-11-05", { keyword: k }));
    const r = composeMonthlyReport(rows, [], ...P, { dataforseoLive: true });
    const kw = r.sections.find((s) => s.id === "keywords")!.metrics;
    expect(kw).toHaveLength(5);
    expect(kw[0]).toMatchObject({ dimension: "f", current: 600 });
  });
});

describe("composeMonthlyReport: honesty about what the numbers are", () => {
  const backlinks = [row("backlinks_summary", 300_000, "2026-11-20")];

  it("labels DataForSEO figures as sample data by default, with no good/bad verdict, and excludes them from the counts", () => {
    const r = composeMonthlyReport(backlinks, [row("backlinks_summary", 400_000, "2026-10-20")], ...P);
    expect(find(r, "backlinks_summary")).toMatchObject({ sample: true, direction: "unknown" });
    expect(r.headline.sampleMetricsCount).toBe(1);
    expect(r.headline.declinedMetricsCount).toBe(0);
    expect(r.notes.join(" ")).toMatch(/sample data, not real measurements/);
  });

  it("treats them as real only when the DataForSEO client is confirmed live", () => {
    const r = composeMonthlyReport(backlinks, [row("backlinks_summary", 400_000, "2026-10-20")], ...P, { dataforseoLive: true });
    expect(find(r, "backlinks_summary")).toMatchObject({ sample: false, direction: "worse" });
    expect(r.notes.join(" ")).not.toMatch(/sample data/);
  });

  it("never guesses a rule for an unknown metric: newest reading, neutral, in 'Other measurements'", () => {
    const r = composeMonthlyReport([row("some_new_metric", 5, "2026-11-02"), row("some_new_metric", 9, "2026-11-09")], [row("some_new_metric", 1, "2026-10-09")], ...P);
    const m = find(r, "some_new_metric")!;
    expect(m).toMatchObject({ label: "Some new metric", current: 9, direction: "neutral" });
    expect(r.sections.find((s) => s.metrics.includes(m))?.title).toBe("Other measurements");
  });

  it("treats changes under 2 percent as flat and flags tiny counts as low volume", () => {
    const r = composeMonthlyReport([row("gsc_impressions", 1010, "2026-11-02"), row("gsc_clicks", 3, "2026-11-02")], [row("gsc_impressions", 1000, "2026-10-02"), row("gsc_clicks", 2, "2026-10-02")], ...P);
    expect(find(r, "gsc_impressions")?.direction).toBe("flat");
    expect(find(r, "gsc_clicks")?.lowVolume).toBe(true);
    expect(r.notes.join(" ")).toMatch(/very small/);
  });

  it("warns when Search Console data stops well before the end of the period", () => {
    const r = composeMonthlyReport([row("gsc_impressions", 10, "2026-11-20")], [], ...P);
    expect(r.notes.join(" ")).toMatch(/ends on 2026-11-20/);
  });

  it("reports a missing side as unknown, never as zero", () => {
    const r = composeMonthlyReport([row("gsc_clicks", 4, "2026-11-02")], [], ...P);
    expect(find(r, "gsc_clicks")).toMatchObject({ current: 4, previous: null, delta: null, percentDelta: null, direction: "unknown" });
  });

  it("accepts dimensions as a JSON string or an object, and Date or string days", () => {
    const r = composeMonthlyReport([{ metric_key: "psi_cls", value: 0.05, period_date: new Date("2026-11-02T00:00:00Z"), dimensions: '{"strategy":"mobile"}' }], [], ...P);
    expect(find(r, "psi_cls", "mobile")?.current).toBe(0.05);
  });

  it("gives the AI citation figures their own section, as percentages, one line per assistant", () => {
    const cur = [
      row("ai_citation_visibility", 0.5, "2026-11-10"), row("ai_citation_visibility", 0.7, "2026-11-24"),
      row("ai_citation_share_of_voice", 0.25, "2026-11-24"),
      row("ai_citation_visibility_by_model", 0.8, "2026-11-24", { model: "chatgpt" }), row("ai_citation_visibility_by_model", 0.2, "2026-11-24", { model: "perplexity" }),
    ];
    const prev = [row("ai_citation_visibility", 0.4, "2026-10-20"), row("ai_citation_visibility_by_model", 0.5, "2026-10-20", { model: "chatgpt" })];
    const r = composeMonthlyReport(cur, prev, ...P);
    const section = r.sections.find((s) => s.id === "ai")!;
    expect(section.title).toBe("AI answers");
    // The two rounds of questions in the period are averaged: (50% + 70%) / 2, against 40% before.
    expect(find(r, "ai_citation_visibility")).toMatchObject({ label: "Mentioned in AI answers", unit: "percent", current: 60, previous: 40, direction: "better", sample: false });
    expect(find(r, "ai_citation_share_of_voice")).toMatchObject({ current: 25, previous: null, direction: "unknown" });
    expect(find(r, "ai_citation_visibility_by_model", "chatgpt")).toMatchObject({ current: 80, previous: 50, direction: "better" });
    expect(find(r, "ai_citation_visibility_by_model", "perplexity")).toMatchObject({ current: 20, previous: null });
    // Known figures never fall into the unlabelled section.
    expect(r.sections.some((s) => s.id === "other")).toBe(false);
    expect(r.sections.map((s) => s.id)).toEqual(["ai"]);
  });

  it("handles no data at all", () => {
    const r = composeMonthlyReport([], [], ...P);
    expect(r.sections).toEqual([]);
    expect(r.headline.totalMetricsTracked).toBe(0);
    expect(r.version).toBe(2);
  });

  it("orders sections as Search, Visits, Speed first", () => {
    const r = composeMonthlyReport([row("psi_lcp", 2000, "2026-11-02", { strategy: "mobile" }), row("ga4_sessions", 1, "2026-11-02"), row("gsc_clicks", 1, "2026-11-02")], [], ...P);
    expect(r.sections.map((s) => s.id)).toEqual(["search", "traffic", "speed"]);
  });
});

describe("monthlyReportTask step structure", () => {
  it("has taskId 'monthly-report' and compose_and_write step", () => {
    expect(monthlyReportTask.taskId).toBe("monthly-report");
    expect(monthlyReportTask.steps).toHaveLength(1);
    expect(monthlyReportTask.steps[0]?.name).toBe("compose_and_write");
  });

  it("never counts the per-search and per-page rows as figures of the report", () => {
    const rows = [
      { metric_key: "gsc_impressions", value: 100, period_date: "2026-11-10", dimensions: {} },
      { metric_key: "gsc_top_query", value: 60, period_date: "2026-11-10", dimensions: { query: "nirf ranking" } },
      { metric_key: "gsc_top_page", value: 40, period_date: "2026-11-10", dimensions: { page: "https://example.com/a" } },
    ];
    const report = composeMonthlyReport(rows, [], "2026-11-01", "2026-11-30");
    const keys = report.sections.flatMap((s) => s.metrics.map((m) => m.key));
    expect(keys).toEqual(["gsc_impressions"]);
    expect(report.headline.totalMetricsTracked).toBe(1);
  });
});
