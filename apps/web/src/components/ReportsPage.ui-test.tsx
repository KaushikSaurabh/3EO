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
  it("lists all four pending reports by kind/period with generation timestamps and review links, without loading payloads", async () => {
    expect(dynamic).toBe("force-dynamic");
    const output = await html(await ReportsPage());
    for (const kind of ["monthly_report", "audit_report"]) expect(mocks.list).toHaveBeenCalledWith({}, "pilot-tenant", { kind }, 50, 0);
    for (const kind of ["monthly_report", "audit_report"]) expect(mocks.statusBreakdown).toHaveBeenCalledWith({}, "pilot-tenant", { kind });
    // 4 from the two per-kind artifact tables' rows + 1 from the combined
    // rail's own "Ready for your review" status label (round 015's drafting shape).
    expect(output.match(/Ready for your review/g)).toHaveLength(5);
    for (let index = 1; index <= 4; index++) expect(output).toContain(`href="/studio/${identifier(index)}"`);
    for (const date of ["2026-08-01", "2026-08-31", "2026-09-01", "2026-09-30"]) expect(output).toContain(`dateTime="${date}"`);
    expect(output).toContain('dateTime="2026-09-30T12:00:00.000Z"');
    expect(output).toContain("Not yet");
    expect(output).toContain('href="/studio?kind=monthly_report"');
    expect(output).toContain('href="/studio?kind=audit_report"');
    expect(output).toContain("Compiled deliverables");
    expect(mocks.detail).not.toHaveBeenCalled();
    expect(output).not.toContain("Recorded payload");
    expect(output).not.toContain("Generate report");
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
    expect(output).toContain("No approval timestamp recorded");
    expect(output).toContain("end-of-record &lt;script&gt;unsafe()&lt;/script&gt;");
    expect(output).not.toContain("Drafted content");
    expect(output).not.toContain("<script>");
    // Round 015: Review record moved into the drafting-shape's 280px aside,
    // the actual content into the main column - both still present, just
    // restructured, not a content regression.
    expect(output).toMatch(/<div class="drafting-shape">[\s\S]*<aside class="drafting-rail studio-review"[^>]*>[\s\S]*Review record/);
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
    expect(output).toContain("Content editing, regeneration and version comparisons are not available here.");
    expect(output).not.toContain("studio-recorded-text");
  });

  it("keeps the two report-kind empty states independent", async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0 });
    mocks.statusBreakdown.mockResolvedValue([]);
    const output = await html(await ReportsPage());
    expect(output).toContain("No monthly reports recorded");
    expect(output).toContain("No audit reports recorded");
    expect(output).not.toContain("Ready for your review");
    expect(output).toContain("No reports recorded yet.");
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
