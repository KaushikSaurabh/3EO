import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage, { dynamic } from "@/app/reports/page";
import StudioArtifactPage from "@/app/studio/[id]/page";
import { Sidebar } from "@/components/Sidebar";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), detail: vi.fn(), statusBreakdown: vi.fn(), live: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/live-report", async (original) => ({ ...(await original<object>()), fetchLiveReport: mocks.live }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.list, fetchArtifactDetail: mocks.detail, fetchArtifactsStatusBreakdown: mocks.statusBreakdown }));

async function resolve(node: ReactNode): Promise<ReactNode> {
  // Preserve keys while resolving JSX's static sibling arrays in this harness.
  if (Array.isArray(node)) return Promise.all(Children.toArray(node).map(resolve));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    // Only manually invoke genuine async Server Components - renderToStaticMarkup
    // can't await them natively. A sync component (Sidebar uses real hooks:
    // useState/usePathname) must stay a real element so React's own render
    // pass provides them, not a bare function call outside any render.
    if (node.type.constructor.name !== "AsyncFunction") return node;
    const component = node.type as (props: unknown) => Promise<ReactNode>;
    return resolve(await component(node.props));
  }
  return node.props.children === undefined ? node : cloneElement(node, undefined, await resolve(node.props.children));
}
async function html(node: ReactNode) { return renderToStaticMarkup(await resolve(node)); }
function identifier(index: number) { return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`; }
function report(index: number, kind: string, month: "08" | "09") {
  return { id: identifier(index), kind, status: "pending_review", period_start: `2026-${month}-01`,
    period_end: `2026-${month}-${month === "08" ? "31" : "30"}`, generated_at: new Date(`2026-${month}-30T12:00:00Z`), approved_at: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.list.mockImplementation(async (_db, _tenant, filters) => {
    const start = filters.kind === "monthly_report" ? 1 : 3;
    return { items: [report(start, filters.kind, "09"), report(start + 1, filters.kind, "08")], total: 2 };
  });
  // Mirrors mocks.list's own default (2 pending_review items per kind) so
  // the combined rail reflects the same fixture, not an unrelated number.
  mocks.statusBreakdown.mockResolvedValue([{ status: "pending_review", count: 2 }]);
  mocks.live.mockResolvedValue(LIVE);
});

const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/ +/g, " ");
const metric = (label: string, direction: string, percentDelta: number, sample = false) => ({ key: label, label, dimension: null, unit: "count", current: 120, previous: 100, delta: 20, percentDelta, direction, sample, lowVolume: false, help: "" });
const ISSUE = { taskId: "sitemap-review", taskLabel: "Sitemap", findingType: "sitemap_error", title: "The sitemap cannot be fetched", why: "Why", fix: "Fix", entityUrl: "https://example.test/sitemap.xml", severity: "warning", tier: "worth", status: "open", firstSeen: "2026-09-02", lastSeen: "2026-09-29", newInPeriod: true, occurrences: 1, note: null };
const LIVE = {
  period: { start: "2026-09-01", end: "2026-09-30" },
  monthly: { version: 2, period: { start: "2026-09-01", end: "2026-09-30" }, previousPeriod: { start: "2026-08-01", end: "2026-08-31" }, notes: [],
    headline: { improvedMetricsCount: 5, declinedMetricsCount: 2, unchangedMetricsCount: 1, sampleMetricsCount: 1, totalMetricsTracked: 9 },
    sections: [{ id: "search", title: "Search", metrics: [metric("Clicks from Google", "better", 20), metric("Times shown in Google", "better", 45), metric("Visits", "worse", -12), metric("Backlinks", "better", 900, true)] }] },
  audit: { version: 2, period: { start: "2026-09-01", end: "2026-09-30" }, issues: [ISSUE],
    summary: { openIssues: 8, resolvedIssues: 3, newInPeriod: 2, openByTier: { attention: 1, worth: 5, info: 2 }, openByTask: [{ taskId: "sitemap-review", label: "Sitemap", open: 8 }] } },
  work: { checks: 40, prepared: 6, newIssues: 2, resolved: 3 },
  charts: { impressions: [{ date: "2026-09-01", value: 10 }, { date: "2026-09-02", value: 14 }], clicks: [], position: [], clickRate: [], visits: [], phoneSpeed: [] },
  functions: [{ label: "Sitemap", href: "/technical/sitemap", area: "SEO", checks: 30, newIssues: 2, prepared: 0 }, { label: "Articles", href: "/studio/articles", area: "All areas", checks: 10, newIssues: 0, prepared: 6 }],
};

// Synthetic JSON payloads exercise the confirmed size range, not production content.
function payload(length: number, large = false) {
  const suffix = "end-of-record <script>unsafe()</script>";
  const data = { summary: "Test compiled report", findings: large ? Array.from({ length: 472 }, (_, index) => ({
    id: index + 1, finding_type: "test_issue", severity: "info",
  })) : [], recorded_note: suffix };
  const padding = length - JSON.stringify(data).length;
  if (padding < 0) throw new Error("Test payload target is too small");
  data.recorded_note = "x".repeat(padding) + suffix;
  return JSON.stringify(data);
}
function detail(storage_ref: string, kind = "audit_report") {
  return { ...report(1, kind, "09"), content: null, storage_ref,
    run_id: "test-run", attempt_count: 1, lint_output: null };
}

describe("Reports entry point and shared JSON review", () => {
  it("is a live report for the chosen period: figures, movers, work by function, issues, exports and the saved reports", async () => {
    expect(dynamic).toBe("force-dynamic");
    const output = await html(await ReportsPage({ searchParams: Promise.resolve({ from: "2026-09-01", to: "2026-09-30" }) }));
    expect(mocks.live).toHaveBeenCalledWith({}, "pilot-tenant", { start: "2026-09-01", end: "2026-09-30" });
    const page = flat(output);
    expect(page).toContain("Report for September 2026");
    expect(page).toContain("compared with August 2026.");
    expect(page).toContain("Figures that improved 5 Of 9 tracked");
    expect(page).toContain("Figures that declined 2 1 did not change");
    expect(page).toContain("Open issues at the end 8 2 found, 3 resolved in the period");
    expect(page).toContain("Checks completed 40 6 drafts and reports prepared");
    // Biggest change first, and a figure from sample data is never called an improvement.
    expect(page).toContain("Improved Times shown in Google 120 Better, +45% Clicks from Google 120 Better, +20% Declined Visits");
    expect(page).toContain("1 figure uses sample data and is not compared.");
    expect(page).toContain("Needs attention 1 Worth fixing 5 For your information 2");
    expect(page).toContain("Function Area Checks completed New issues found Drafts and reports prepared Sitemap SEO 30 2 0 Articles All areas 10 0 6");
    // A chart per figure for the days in the period; a figure with too few days says so and draws no line.
    expect(output.match(/overview-chart"/g)).toHaveLength(6);
    expect(page).toContain("2 Sept 2026: 14");
    expect(page).toContain("Clicks from Google Fewer than two days of data in this period.");
    // The period in the address is the period in both exports.
    expect(output).toContain('href="/reports/export?from=2026-09-01&amp;to=2026-09-30"');
    expect(output).toContain("Print or save as PDF");
    expect(output).toContain('<a aria-current="page" href="/reports?from=2026-09-01&amp;to=2026-09-30">September 2026</a>');
    // The saved monthly reports: one row per period, each linked with its status.
    const history = flat(output.slice(output.indexOf("Monthly reports on record")));
    expect(history).toContain("Period Monthly report Site audit September 2026 Read it : monthly report, September 2026 Ready for your review Read it : site audit, September 2026 Ready for your review August 2026");
    for (let index = 1; index <= 4; index++) expect(output).toContain(`href="/studio/${identifier(index)}"`);
    // Saved reports are listed, never opened, to build this page.
    expect(mocks.detail).not.toHaveBeenCalled();
    expect(output).not.toMatch(/monthly_report|audit_report|DataForSEO|Recorded payload/);
  });

  it("shows last month when no dates are given or the dates make no sense", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-09T06:00:00Z"), toFake: ["Date"] });
    try {
      await ReportsPage({});
      expect(mocks.live).toHaveBeenLastCalledWith({}, "pilot-tenant", { start: "2026-11-01", end: "2026-11-30" });
      for (const query of [{ from: "2026-11-30", to: "2026-11-01" }, { from: "2026-12-01", to: "2027-01-01" }, { from: "yesterday", to: "2026-12-01" }, { from: "2024-01-01", to: "2026-12-01" }]) {
        await ReportsPage({ searchParams: Promise.resolve(query) });
        expect(mocks.live, JSON.stringify(query)).toHaveBeenLastCalledWith({}, "pilot-tenant", { start: "2026-11-01", end: "2026-11-30" });
      }
      await ReportsPage({ searchParams: Promise.resolve({ from: "2026-11-10", to: "2026-12-09" }) });
      expect(mocks.live).toHaveBeenLastCalledWith({}, "pilot-tenant", { start: "2026-11-10", end: "2026-12-09" });
    } finally { vi.useRealTimers(); }
  });

  it("counts an issue as it stood at the end of the period, and makes a spreadsheet that cannot run formulas", async () => {
    const { asOfPeriod, reportCsv } = await vi.importActual<typeof import("@/lib/live-report")>("@/lib/live-report");
    const row = (name: string, first: string, resolved: string | null) => ({ name, first_seen_at: `${first}T10:00:00Z`, resolved_at: resolved ? `${resolved}T10:00:00Z` : null });
    const kept = asOfPeriod([row("fixed before", "2026-08-01", "2026-08-20"), row("fixed during", "2026-08-01", "2026-09-10"), row("fixed after", "2026-09-05", "2026-10-02"), row("still open", "2026-09-30", null), row("found later", "2026-10-01", null)], { start: "2026-09-01", end: "2026-09-30" });
    expect(kept.map((r) => `${r.name}:${r.resolved_at ? "resolved" : "open"}`)).toEqual(["fixed during:resolved", "fixed after:open", "still open:open"]);
    const csv = reportCsv({ ...LIVE, audit: { ...LIVE.audit, issues: [{ ...ISSUE, title: '=HYPERLINK("x")', entityUrl: "https://example.test/a,b" }] } } as never);
    expect(csv).toContain(`"'=HYPERLINK(""x"")","https://example.test/a,b",Worth fixing,open`);
    expect(csv).toContain("Search,Clicks from Google,,120,100,20,20,better,no");
    expect(csv).toContain("Sitemap,SEO,30,2,0");
  });

  it.each([["monthly_report", 211], ["audit_report", 335], ["monthly_report", 1802]] as const)("reuses Studio's structured rendering for a %s payload of %i characters", async (kind, size) => {
    const storage = payload(size);
    expect(storage).toHaveLength(size);
    mocks.detail.mockResolvedValue(detail(storage, kind));
    const output = await html(await StudioArtifactPage({ params: Promise.resolve({ id: identifier(1) }) }));
    expect(mocks.detail).toHaveBeenCalledWith({}, "pilot-tenant", identifier(1));
    expect(output).toContain("Older report format");
    expect(output).toContain("Test compiled report");
    expect(output).toContain("Ready for your review");
    expect(output).toContain("Approved</dt><dd>Not yet</dd>");
    expect(output).toContain("end-of-record &lt;script&gt;unsafe()&lt;/script&gt;");
    expect(output).not.toContain("Drafted content");
    expect(output).not.toContain("<script>");
    // Round 015: Review record moved into the drafting-shape's 280px aside,
    // the actual content into the main column - both still present, just
    // restructured, not a content regression.
    expect(output).toMatch(/<div class="drafting-shape">[\s\S]*<aside class="drafting-rail studio-review"[^>]*>[\s\S]*>Review<\/h2>/);
    expect(output).toContain("Older report format");
  });

  it("handles a 37,158-character JSON payload using the existing collapsible structured table without truncation", async () => {
    const storage = payload(37158, true);
    expect(storage).toHaveLength(37158);
    mocks.detail.mockResolvedValue(detail(storage));
    const output = await html(await StudioArtifactPage({ params: Promise.resolve({ id: identifier(1) }) }));
    expect(output).toContain('class="studio-nested" open=""');
    expect(output).toContain("472 items");
    expect(output).toContain("studio-payload-table");
    expect(output).toContain("472 rows");
    expect(output.match(/<tr>/g)).toHaveLength(473);
    expect(output).toMatch(/<td><span[^>]*>472<\/span><\/td>/);
    expect(output).toContain("end-of-record &lt;script&gt;unsafe()&lt;/script&gt;");
    expect(output).not.toMatch(/Artifact ID|Run ID/);
    expect(output).not.toContain("studio-recorded-text");
  });

  it("says so when nothing ran and no report is saved", async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0 });
    mocks.live.mockResolvedValue({ ...LIVE, functions: [] });
    const output = await html(await ReportsPage({}));
    expect(output).toContain("No checks ran in this period.");
    expect(output).toContain("No monthly report has been saved yet.");
    expect(output).not.toContain("Ready for your review");
  });

  it("does not query reports without a tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(await ReportsPage({}))).toContain("No brand available");
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("propagates a failed report-list query instead of showing an empty result", async () => {
    mocks.list.mockRejectedValueOnce(new Error("report query failed"));
    await expect(ReportsPage({})).rejects.toThrow("report query failed");
  });

  it("activates the existing Reports sidebar entry", () => {
    expect(renderToStaticMarkup(<Sidebar />)).toMatch(/href="\/reports"[^>]*>Reports/);
  });

  it("the menu is a closed drawer with a button that says what it controls", () => {
    const markup = renderToStaticMarkup(<Sidebar />);
    expect(markup).toContain('<button type="button" class="sidebar-menu-button print-hide" aria-expanded="false" aria-controls="primary-nav">Menu</button>');
    expect(markup).toContain('<nav id="primary-nav" class="sidebar" aria-label="Primary">');
    // No backdrop is rendered while the drawer is closed, so nothing invisible sits over the page.
    expect(markup).not.toContain("sidebar-backdrop");
  });
});
