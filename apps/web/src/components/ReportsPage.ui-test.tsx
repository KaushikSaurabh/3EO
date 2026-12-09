import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage, { dynamic } from "@/app/reports/page";
import StudioArtifactPage from "@/app/studio/[id]/page";
import { Sidebar } from "@/components/Sidebar";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), detail: vi.fn(), statusBreakdown: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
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
});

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
  it("leads with what the latest reports say, then gives the report history by period", async () => {
    expect(dynamic).toBe("force-dynamic");
    const metric = (label: string, direction: string, percentDelta: number, sample = false) => ({ key: label, label, dimension: null, unit: "count", current: 120, previous: 100, delta: 20, percentDelta, direction, sample, lowVolume: false, help: "" });
    const monthly = { version: 2, period: { start: "2026-09-01", end: "2026-09-30" }, previousPeriod: { start: "2026-08-01", end: "2026-08-31" }, notes: [],
      headline: { improvedMetricsCount: 5, declinedMetricsCount: 2, unchangedMetricsCount: 1, sampleMetricsCount: 1, totalMetricsTracked: 9 },
      sections: [{ id: "search", title: "Search", metrics: [metric("Clicks from Google", "better", 20), metric("Times shown in Google", "better", 45), metric("Visits", "worse", -12), metric("Backlinks", "better", 900, true)] }] };
    const auditReport = { version: 2, period: { start: "2026-09-01", end: "2026-09-30" }, issues: [],
      summary: { openIssues: 8, resolvedIssues: 3, newInPeriod: 2, openByTier: { attention: 1, worth: 5, info: 2 }, openByTask: [] } };
    mocks.detail.mockImplementation(async (_db, _tenant, wanted) => detail(JSON.stringify(wanted === identifier(1) ? monthly : auditReport), wanted === identifier(1) ? "monthly_report" : "audit_report"));
    const output = await html(await ReportsPage());
    for (const kind of ["monthly_report", "audit_report"]) expect(mocks.list).toHaveBeenCalledWith({}, "pilot-tenant", { kind }, 50, 0);
    // Only the newest report of each kind is opened for its figures.
    expect(mocks.detail).toHaveBeenCalledTimes(2);
    const page = output.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(page).toContain("4 reports are ready to read. The figures below cover September 2026.");
    expect(page).toContain("Figures that improved 5 Of 9 tracked, September 2026");
    expect(page).toContain("Figures that declined 2 1 did not change");
    expect(page).toContain("Open issues in the audit 8 2 new, 3 resolved, September 2026");
    expect(page).toContain("Ready to read 4 0 reports approved so far");
    // Biggest change first, and a figure from sample data is never called an improvement.
    expect(page).toMatch(/What improved most Times shown in Google 120 Better, \+45% Clicks from Google 120 Better, \+20% What declined most Visits/);
    expect(page).not.toContain("Backlinks");
    expect(page).toContain("1 figure uses sample data and is not compared.");
    expect(page).toContain("Needs attention 1 Worth fixing 5 For your information 2");
    expect(output).toMatch(new RegExp(`<a class="findings-button" href="/studio/${identifier(1)}">Read the full report`));
    expect(output).toMatch(new RegExp(`<a class="findings-button" href="/studio/${identifier(3)}">Read the full audit`));
    // History: one row per period, each report linked with its status.
    const history = output.slice(output.indexOf("Report history")).replace(/<[^>]+>/g, " ").replace(/ +/g, " ");
    expect(history).toMatch(/Period Monthly report Site audit September 2026 Read it : monthly report, September 2026 Ready for your review Read it : site audit, September 2026 Ready for your review August 2026/);
    for (let index = 1; index <= 4; index++) expect(output).toContain(`href="/studio/${identifier(index)}"`);
    expect(output).not.toMatch(/monthly_report|audit_report|Compiled deliverables|Recorded payload/);
  });

  it("takes its figures from the most recent report that has them, and still links a newer one that does not", async () => {
    const readableReport = { version: 2, period: { start: "2026-08-01", end: "2026-08-31" }, previousPeriod: { start: "2026-07-01", end: "2026-07-31" }, notes: [], sections: [],
      headline: { improvedMetricsCount: 3, declinedMetricsCount: 0, unchangedMetricsCount: 0, sampleMetricsCount: 0, totalMetricsTracked: 3 } };
    mocks.detail.mockImplementation(async (_db, _tenant, wanted) => detail(JSON.stringify(wanted === identifier(2) ? readableReport : { summary: "old" }), "monthly_report"));
    const output = await html(await ReportsPage());
    const page = output.replace(/<[^>]+>/g, " ").replace(/ +/g, " ");
    expect(page).toContain("Figures that improved 3 Of 3 tracked, August 2026");
    expect(output).toMatch(new RegExp(`<a class="findings-button" href="/studio/${identifier(2)}">Read the full report`));
    expect(page).toContain("The report for September 2026 is also available. Read it");
  });

  it("a report with no figures the page can read still gets its link", async () => {
    mocks.detail.mockResolvedValue(detail(JSON.stringify({ summary: "old" })));
    // An August report prepared after the September one is still not the latest report.
    mocks.list.mockImplementation(async (_db, _tenant, filters) => ({ items: [report(2, filters.kind, "08"), report(1, filters.kind, "09")], total: 2 }));
    const page = (await html(await ReportsPage())).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(page).toContain("Figures that improved No data");
    expect(page).toContain("Read the full report");
    expect(page).not.toContain("What improved most");
    // The newest period is looked at first, whatever order the reports were prepared in.
    expect(mocks.detail.mock.calls[0][2]).toBe(identifier(1));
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
    expect(output).toContain("Recorded fields for 472 payload rows");
    expect(output.match(/<tr>/g)).toHaveLength(473);
    expect(output).toMatch(/<td><span[^>]*>472<\/span><\/td>/);
    expect(output).toContain("end-of-record &lt;script&gt;unsafe()&lt;/script&gt;");
    expect(output).not.toMatch(/Artifact ID|Run ID/);
    expect(output).not.toContain("studio-recorded-text");
  });

  it("keeps the two report-kind empty states independent", async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0 });
    mocks.statusBreakdown.mockResolvedValue([]);
    const output = await html(await ReportsPage());
    expect(output).toContain("No monthly report has been prepared yet.");
    expect(output).toContain("No audit report has been prepared yet.");
    expect(output).not.toContain("Ready for your review");
    expect(output).toContain("The first report is prepared after the first month of checks.");
    expect(mocks.detail).not.toHaveBeenCalled();
  });

  it("does not query reports without a tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(await ReportsPage())).toContain("No brand available");
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("propagates a failed report-list query instead of showing an empty result", async () => {
    mocks.list.mockRejectedValueOnce(new Error("report query failed"));
    await expect(ReportsPage()).rejects.toThrow("report query failed");
  });

  it("activates the existing Reports sidebar entry", () => {
    expect(renderToStaticMarkup(<Sidebar />)).toMatch(/href="\/reports"[^>]*>Reports/);
  });
});
