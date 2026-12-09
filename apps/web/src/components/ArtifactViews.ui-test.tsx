import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArtifactContent } from "./ArtifactContent";
import { MarkdownContent } from "./MarkdownContent";

const metric = (over: object) => ({
  key: "gsc_clicks", label: "Clicks from Google Search", dimension: null, unit: "count", current: 3, previous: 2, delta: 1, percentDelta: 50,
  direction: "better", sample: false, lowVolume: true, daysCurrent: 20, daysPrevious: 20, help: "People who clicked through.", ...over,
});
const monthly = {
  version: 2, period: { start: "2026-11-01", end: "2026-11-30" }, previousPeriod: { start: "2026-10-02", end: "2026-10-31" },
  sections: [
    { id: "search", title: "Google Search", metrics: [metric({}), metric({ key: "gsc_position", label: "Average Google position", unit: "position", current: 11, previous: 12, delta: -1, percentDelta: -8.3, lowVolume: false, help: "1 is the top." })] },
    { id: "speed", title: "Page speed", metrics: [metric({ key: "psi_lcp", label: "Loading speed", dimension: "mobile", unit: "ms", current: 2400, previous: 2000, delta: 400, percentDelta: 20, direction: "worse", lowVolume: false })] },
    { id: "backlinks", title: "Backlinks", metrics: [metric({ key: "backlinks_summary", label: "Total backlinks", current: 300000, previous: 400000, direction: "unknown", sample: true, lowVolume: false })] },
  ],
  notes: ["Backlink and keyword figures come from DataForSEO's test mode. They are sample data, not real measurements."],
  headline: { totalMetricsTracked: 4, improvedMetricsCount: 2, declinedMetricsCount: 1, unchangedMetricsCount: 0, sampleMetricsCount: 1 },
};
const audit = {
  version: 2, period: { start: "2026-11-01", end: "2026-11-30" },
  summary: { openIssues: 2, resolvedIssues: 1, newInPeriod: 1, openByTier: { attention: 1, worth: 1, info: 0 }, openByTask: [{ taskId: "sitemap-review", label: "Sitemap", open: 2 }] },
  issues: [
    { taskId: "sitemap-review", taskLabel: "Sitemap", findingType: "sitemap_fetch_error", title: "The sitemap cannot be fetched", why: "Crawlers use it to find pages.", fix: "Restore the sitemap.", entityUrl: "https://s.test/sitemap.xml", severity: "error", tier: "attention", status: "open", firstSeen: "2026-09-06", lastSeen: "2026-12-06", newInPeriod: false, occurrences: 92, note: "HTTP 404 Not Found" },
    { taskId: "sitemap-review", taskLabel: "Sitemap", findingType: "sitemap_not_submitted", title: "The sitemap is not submitted", why: null, fix: null, entityUrl: null, severity: "warning", tier: "worth", status: "open", firstSeen: "2026-11-02", lastSeen: "2026-12-06", newInPeriod: true, occurrences: 1, note: null },
    { taskId: "gsc-technical-health", taskLabel: "Google Search Console health", findingType: "coverage_issue", title: "Google reports a coverage problem", why: null, fix: null, entityUrl: "javascript:alert(1)", severity: "warning", tier: "worth", status: "resolved", firstSeen: "2026-09-06", lastSeen: "2026-09-06", newInPeriod: false, occurrences: 1, note: null },
  ],
};
const render = (kind: string, value: unknown) => renderToStaticMarkup(<ArtifactContent artifact={{ kind, content: null, storage_ref: JSON.stringify(value) }} />);

describe("monthly report reads as plain language", () => {
  const html = render("monthly_report", monthly);
  it("opens with a sentence, not a table", () => {
    expect(html).toContain("November 2026 at a glance");
    expect(html).not.toContain("DataForSEO");
    expect(html).toContain("Compared with 2 Oct 2026 to 31 Oct 2026, 2 measurements got better, 1 got worse and 0 stayed about the same.");
    expect(html).toContain("1 figure below is sample data and not counted.");
  });
  it("shows labels, explanations, units and the verdict in words", () => {
    expect(html).toContain("Clicks from Google Search");
    expect(html).toContain("People who clicked through.");
    expect(html).toContain("2.4 s"); // milliseconds shown as seconds
    expect(html).toContain(">Better<");
    expect(html).toContain(">Worse<");
    expect(html).toContain(">Mobile<");
    expect(html).toContain("(small numbers)");
    expect(html).not.toContain("gsc_clicks"); // no raw metric keys
  });
  it("marks sample data and says so in a visible note instead of giving it a verdict", () => {
    expect(html).toContain("Sample data");
    expect(html).toContain(">Not compared<");
    expect(html).toContain("sample data, not real measurements");
  });
  it("is accessible: captioned regions, column headers", () => {
    expect(html).toContain('aria-label="Google Search measurements"');
    expect(html).toMatch(/<th scope="col">Measurement<\/th>/);
  });
});

describe("audit report reads as plain language", () => {
  const html = render("audit_report", audit);
  it("summarises in a sentence and groups by how serious", () => {
    expect(html).toContain("Site audit for November 2026");
    expect(html).toContain("2 open issues: 1 needs attention, 1 worth fixing and 0 for information. 1 resolved, 1 first seen this period.");
    expect(html).toContain("Needs attention");
    expect(html).toContain("Worth fixing");
  });
  it("says what each issue means and what to do, and how often it was seen", () => {
    expect(html).toContain("What it means");
    expect(html).toContain("Crawlers use it to find pages.");
    expect(html).toContain("What to do");
    expect(html).toContain("HTTP 404 Not Found");
    expect(html).toContain("seen 92 times");
    expect(html).toContain("New this period.");
  });
  it("links only real web addresses, and keeps resolved issues folded away", () => {
    expect(html).toContain('href="https://s.test/sitemap.xml"');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain("1 resolved issue");
  });
  it("has an honest empty state", () => {
    const empty = render("audit_report", { ...audit, summary: { ...audit.summary, openIssues: 0, openByTask: [] }, issues: [] });
    expect(empty).toContain("No open issues. Everything the checks looked at is passing.");
  });
});

describe("audit report groups same-kind issues instead of repeating one paragraph", () => {
  const missing = (file: string) => ({ ...audit.issues[1]!, findingType: "ai_discovery_file_missing", taskId: "ai-discovery-files-audit", taskLabel: "AI discovery files", title: "An AI discovery file is missing", why: "Files like llms.txt help AI assistants.", fix: "Publish the file.", entityUrl: `https://s.test/${file}`, tier: "worth", severity: "warning", note: `missing: /${file}` });
  const many = { ...audit, summary: { ...audit.summary, openIssues: 4 }, issues: [missing("a.txt"), missing("b.json"), missing("c.md"), audit.issues[0]!] };
  const html = render("audit_report", many);

  it("three or more of a kind share ONE card with the explanation once and every address listed", () => {
    expect(html.match(/What it means/g)).toHaveLength(2); // one group card + the single sitemap issue
    expect(html.match(/Files like llms\.txt help AI assistants\./g)).toHaveLength(1);
    expect(html).toContain("3 affected");
    for (const f of ["a.txt", "b.json", "c.md"]) expect(html).toContain(`href="https://s.test/${f}"`);
  });
  it("fewer than three stay as individual cards", () => {
    const two = render("audit_report", { ...many, issues: [missing("a.txt"), missing("b.json")] });
    expect(two.match(/An AI discovery file is missing/g)).toHaveLength(2);
    expect(two).not.toContain("affected");
  });
});

describe("older, inaccurate report formats are not shown as if they were fine", () => {
  it.each(["monthly_report", "audit_report"])("%s in the old shape shows a warning and folds the raw data away", (kind) => {
    const html = render(kind, { period: { start: "2026-11-01" }, metrics: [{ metricKey: "psi_lcp", currentValue: 213414 }] });
    expect(html).toContain("Older report format");
    expect(html).toContain("The same period, with full figures, is on the Reports page.");
    expect(html).toContain("<details");
  });
});

describe("backlink list", () => {
  const list = { target: "https://edunews.today", fetchedAt: "2026-12-04T16:18:54Z", sample: true, items: [{ urlFrom: "https://a.test/post", urlTo: "https://edunews.today/policy", anchor: "great read", dofollow: true, firstSeen: "2026-11-01", domainFromRank: 60, backlinkSpamScore: 3, isNew: false, isLost: false }] };
  it("is a table with column meanings and a clear sample warning", () => {
    const html = render("backlink_list", list);
    expect(html).toContain("Links pointing to edunews.today");
    expect(html).toContain("Sample data.");
    expect(html).toContain("do not act on them");
    expect(html).toContain("Passes ranking credit");
    expect(html).toContain("great read");
    expect(html).toContain("/policy");
  });
  it("shows a malformed link as text instead of crashing", () => {
    const html = render("backlink_list", { ...list, sample: false, items: [{ ...list.items[0], urlTo: "http://[bad" }] });
    expect(html).toContain("http://[bad");
    expect(html).not.toContain("Sample data.");
  });
});

describe("drafted text is rendered as formatted text, safely", () => {
  const md = "## Heading\n\n- first item\n- second item\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[safe](https://example.test/x) and [bad](javascript:alert(1))\n\n![pixel](https://track.test/p.png)\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>";
  const html = renderToStaticMarkup(<MarkdownContent text={md} />);
  it("formats headings, lists and tables", () => {
    expect(html).toContain("<h2>Heading</h2>");
    expect(html).toContain("<li>first item</li>");
    expect(html).toContain("<table");
    expect(html).toContain('role="region"');
  });
  it("opens http(s) links safely and neutralises other protocols", () => {
    expect(html).toContain('href="https://example.test/x"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("javascript:");
  });
  it("never renders images or raw HTML from model text", () => {
    expect(html).not.toContain("<img");
    expect(html).not.toContain("track.test");
    expect(html).not.toContain("<script");
    // raw HTML shows as escaped, inert text; the invariant is that no real element carries a handler
    expect(html).not.toMatch(/<[a-z][^>]*\sonerror\s*=/i);
    expect(html).toContain("&lt;script&gt;");
  });
  it("text artifacts get the formatted view plus the original text; code kinds stay as code", () => {
    const text = renderToStaticMarkup(<ArtifactContent artifact={{ kind: "page_speed_recommendations", content: "# Plan\n\n- do this", storage_ref: "inline" }} />);
    expect(text).toContain("<h1>Plan</h1>");
    expect(text).toContain("View the original text");
    const code = renderToStaticMarkup(<ArtifactContent artifact={{ kind: "schema_json", content: '{"@type":"Article"}', storage_ref: "inline" }} />);
    expect(code).toContain("&quot;@type&quot;");
    expect(code).not.toContain("<h1>");
    expect(code).not.toContain("View the original text");
  });
});
