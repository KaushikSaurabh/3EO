import { describe, expect, it } from "vitest";
import { describeChange, formatValue, monthYear, parseAuditReport, parseBacklinkList, parseMonthlyReport, plural, shortDate } from "./report-view";

describe("formatValue shows a number in the unit a reader expects", () => {
  it.each([
    ["count", 1123853, "1,123,853"], ["count", 3, "3"],
    ["percent", 0.86, "0.9%"], ["position", 10.9776, "11.0"],
    ["ms", 2400, "2.4 s"], ["ms", 850, "850 ms"], ["ms", 213414.3, "213.4 s"],
    ["score", 84.08, "84"], ["unitless", 0.1019, "0.102"],
  ] as const)("%s %s -> %s", (unit, value, text) => expect(formatValue(unit, value)).toBe(text));

  it("shows a missing value as 'No data', never as zero", () => expect(formatValue("count", null)).toBe("No data"));
});

describe("describeChange puts the verdict in words first", () => {
  const base = { delta: 1, percentDelta: 50, unit: "count" as const, sample: false };
  it("better / worse with the size of the change", () => {
    expect(describeChange({ ...base, direction: "better" })).toEqual({ label: "Better", detail: "+50%" });
    expect(describeChange({ ...base, direction: "worse", delta: -1, percentDelta: -33.3 })).toEqual({ label: "Worse", detail: "-33%" });
  });
  it("adds the absolute change for units where it means something (position, speed)", () => {
    const c = describeChange({ direction: "better", delta: -0.98, percentDelta: -8.2, unit: "position", sample: false });
    expect(c.label).toBe("Better");
    expect(c.detail).toContain("−1.0");
  });
  it("flat, unknown and sample are never presented as a verdict", () => {
    expect(describeChange({ ...base, direction: "flat" })).toEqual({ label: "No change", detail: "" });
    expect(describeChange({ ...base, direction: "unknown" }).label).toBe("Not comparable");
    expect(describeChange({ ...base, direction: "better", sample: true }).label).toBe("Not compared");
  });
});

describe("parse guards treat stored JSON as untrusted", () => {
  const monthly = { version: 2, period: { start: "2026-11-01", end: "2026-11-30" }, previousPeriod: { start: "2026-10-02", end: "2026-10-31" }, sections: [{ id: "search", title: "Google Search", metrics: [] }], notes: [], headline: {} };
  it("accepts a version 2 monthly report and rejects the old format and junk", () => {
    expect(parseMonthlyReport(monthly)).not.toBeNull();
    expect(parseMonthlyReport({ ...monthly, version: 1 })).toBeNull();
    expect(parseMonthlyReport({ period: {}, metrics: [] })).toBeNull(); // the old shape
    expect(parseMonthlyReport({ ...monthly, sections: [{ id: "x", title: "x" }] })).toBeNull();
    expect(parseMonthlyReport(null)).toBeNull();
    expect(parseMonthlyReport("text")).toBeNull();
    expect(parseMonthlyReport([monthly])).toBeNull();
  });

  it("audit report guard", () => {
    const audit = { version: 2, period: { start: "a", end: "b" }, summary: { openByTier: {}, openByTask: [] }, issues: [] };
    expect(parseAuditReport(audit)).not.toBeNull();
    expect(parseAuditReport({ ...audit, version: undefined })).toBeNull();
    expect(parseAuditReport({ ...audit, summary: {} })).toBeNull();
    expect(parseAuditReport({ summary: { countsBySeverity: {} }, findingsBySeverity: {} })).toBeNull(); // the old shape
  });

  it("backlink list guard cleans fields and defaults the sample flag to false", () => {
    const list = parseBacklinkList({ target: "https://x.test", fetchedAt: "2026-12-04T00:00:00Z", items: [{ urlFrom: "https://a.test/p", urlTo: "https://x.test/", anchor: "", dofollow: "yes", domainFromRank: "high", isNew: true }, "junk", null] });
    expect(list?.sample).toBe(false);
    expect(list?.items).toHaveLength(1);
    expect(list?.items[0]).toMatchObject({ anchor: null, dofollow: null, domainFromRank: null, isNew: true });
    expect(parseBacklinkList({ target: "https://x.test", items: [], sample: true })?.sample).toBe(true);
    expect(parseBacklinkList({ items: [] })).toBeNull();
  });
});

describe("date and count wording", () => {
  it("month and short dates are UTC and pinned to en-GB", () => {
    expect(monthYear("2026-11-01")).toBe("November 2026");
    expect(shortDate("2026-12-07T23:59:00Z")).toBe("7 Dec 2026");
    expect(shortDate(null)).toBe("unknown");
  });
  it("plural", () => {
    expect(plural(1, "issue")).toBe("1 issue");
    expect(plural(3, "issue")).toBe("3 issues");
    expect(plural(1234, "link")).toBe("1,234 links");
  });
});
