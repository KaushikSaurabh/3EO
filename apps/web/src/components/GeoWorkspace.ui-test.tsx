import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CitationPage, { dynamic as citationDynamic } from "@/app/ai/citation-tracking/page";
import BattlecardsPage, { dynamic as battlecardsDynamic } from "@/app/ai/battlecards/page";
import { Sidebar } from "@/components/Sidebar";
import type { FindingListItem, FindingListFilters } from "@/lib/findings-data";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), findings: vi.fn(), artifacts: vi.fn(), severityBreakdown: vi.fn(), statusBreakdown: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/findings-data", () => ({ fetchFindingsList: mocks.findings, fetchFindingsSeverityBreakdown: mocks.severityBreakdown }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.artifacts, fetchArtifactsStatusBreakdown: mocks.statusBreakdown }));

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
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
function props(query: FindingsSearchParams = {}) { return { searchParams: Promise.resolve(query) }; }
const types = ["ai_citation_content_gap", "ai_citation_discovered_competitor", "ai_citation_persona_variants", "ai_citation_prompt_highlights", "ai_citation_query_fan_out", "ai_citation_web_query_insight"];
const discovery = types[1];
function row(index: number, type = discovery): FindingListItem {
  return { id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, task_id: "ai-citation-tracking",
    finding_type: type, severity: "info", entity_url: null,
    first_seen_at: new Date("2026-10-01T12:00:00Z"), last_seen_at: new Date("2026-10-07T12:00:00Z"), resolved_at: null };
}
let records: FindingListItem[];
beforeEach(() => {
  vi.clearAllMocks();
  records = [];
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.artifacts.mockResolvedValue({ items: [], total: 0 });
  mocks.statusBreakdown.mockResolvedValue([]);
  mocks.findings.mockImplementation(async (_db: unknown, tenantId: string, filters: FindingListFilters, limit: number, offset: number) => {
    expect(tenantId).toBe("pilot-tenant");
    const filtered = records.filter(item => item.task_id === filters.taskId && (!filters.findingType || item.finding_type === filters.findingType) && (!filters.severity || item.severity === filters.severity) &&
      (filters.status === "resolved" ? item.resolved_at !== null : filters.status === "open" ? item.resolved_at === null : true));
    return { items: filtered.slice(offset, offset + limit), total: filtered.length };
  });
  // Mirrors the real fetchFindingsSeverityBreakdown's own grouping, scoped
  // by task/status the same way, from the same synthetic records - keeps
  // the monitor-shape rail's stat consistent with what each test's records
  // actually contain, not an unrelated hardcoded number.
  mocks.severityBreakdown.mockImplementation(async (_db: unknown, tenantId: string, filters: { taskId?: string; status?: "open" | "all" }) => {
    expect(tenantId).toBe("pilot-tenant");
    const filtered = records.filter(item => item.task_id === filters.taskId &&
      (filters.status === "open" ? item.resolved_at === null : true));
    const counts = new Map<string, number>();
    for (const item of filtered) counts.set(item.severity, (counts.get(item.severity) ?? 0) + 1);
    return Array.from(counts, ([severity, count]) => ({ severity, count })).sort((a, b) => b.count - a.count);
  });
});

describe("GEO visibility and derived competitor discovery", () => {
  it("keeps both new pages dynamic", () => {
    expect([citationDynamic, battlecardsDynamic]).toEqual(["force-dynamic", "force-dynamic"]);
  });

  it("renders the six-type-aware real empty citation state", async () => {
    const output = await html(await CitationPage(props()));
    expect(mocks.findings).toHaveBeenCalledWith({}, "pilot-tenant", { status: "all", severity: undefined, taskId: "ai-citation-tracking" }, 50, 0);
    expect(output).toContain("No AI citation observations recorded yet");
    expect(output).toContain("0 findings");
    for (const type of types) expect(output).toContain(`value="${type}"`);
    expect(output).not.toContain("citation rate");
    expect(output).not.toContain("<svg");
  });

  it("renders the honest empty discovery preset as a derived view of the same task", async () => {
    const output = await html(await CitationPage(props({ findingType: discovery })));
    expect(output).toContain("GEO · Competitor discovery");
    expect(output).toContain("No competitor discovery observations recorded yet");
    expect(output).toContain("Derived from AI citation tracking");
    expect(mocks.findings).toHaveBeenCalledTimes(1);
    expect(mocks.findings.mock.calls[0][2].taskId).toBe("ai-citation-tracking");
    expect(output).toContain(`value="${discovery}" selected=""`);
  });

  it("shows all six named finding categories and links each recorded row to the existing detail flow", async () => {
    records = types.map((type, index) => row(index + 1, type));
    const output = await html(await CitationPage(props()));
    expect(output).toContain("6 findings");
    for (const item of records) expect(output).toContain(`href="/findings/${item.id}"`);
    for (const label of ["Content gaps", "Discovered competitors", "Persona variants", "Prompt highlights", "Query fan-out", "Web query insights"]) expect(output).toContain(label);
  });

  it("filters the entire task result before pagination and preserves the type/status/severity in Next links", async () => {
    records = Array.from({ length: 60 }, (_, index) => row(index + 1, types[0])).concat(
      Array.from({ length: 55 }, (_, index) => row(index + 61)));
    const first = await html(await CitationPage(props({ findingType: discovery, status: "open", severity: "info" })));
    expect(first).toContain("55 findings");
    expect(first.match(/href="\/findings\//g)).toHaveLength(50);
    expect(first).toContain(`href="/findings/${records[60].id}"`);
    expect(first).not.toContain(`href="/findings/${records[0].id}"`);
    expect(first).toContain("Page 1 of 2");
    const next = first.match(/href="([^"]*)"[^>]*>Next →<\/a>/)?.[1].replace(/&amp;/g, "&");
    expect(next).toBeDefined();
    const url = new URL(next!, "https://example.test");
    expect(url.searchParams.get("findingType")).toBe(discovery);
    expect(url.searchParams.get("status")).toBe("open");
    expect(url.searchParams.get("severity")).toBe("info");
    const second = await html(await CitationPage(props(Object.fromEntries(url.searchParams))));
    expect(second.match(/href="\/findings\//g)).toHaveLength(5);
    expect(second).toContain(`href="/findings/${records[114].id}"`);
    expect(second).not.toContain(`href="/findings/${records[60].id}"`);
    expect(mocks.findings.mock.calls.map(call => call[4])).toEqual([0, 50]);
    expect(mocks.findings.mock.calls[0][2].findingType).toBe(discovery);
    expect(second).not.toContain("Next →");
  });

  it("supports every named type filter rather than only the discovery preset", async () => {
    records = types.map((type, index) => row(index + 1, type));
    for (const type of types) {
      const output = await html(await CitationPage(props({ findingType: type })));
      expect(output).toContain("1 finding");
      expect(output.match(/href="\/findings\//g)).toHaveLength(1);
    }
  });

  it("recovers an out-of-range derived page while preserving the type filter", async () => {
    records = [row(1)];
    const output = await html(await CitationPage(props({ findingType: discovery, page: "3" })));
    expect(output).toContain("No findings on this page");
    expect(output).toContain(`href="/ai/citation-tracking?status=all&amp;findingType=${discovery}"`);
    expect(output).toContain("Return to the first page");
  });

  it("ignores unknown type/task overrides and keeps unrecognized future finding types visible in the full view", async () => {
    records = [row(1, "future_recorded_type")];
    const output = await html(await CitationPage(props({ findingType: "invented", taskId: "different-task" })));
    // Shown under a readable name, never the stored key.
    expect(output).toContain("Future recorded type");
    expect(output).not.toContain("future_recorded_type");
    expect(mocks.findings).toHaveBeenCalledWith({}, "pilot-tenant", { status: "all", severity: undefined, taskId: "ai-citation-tracking" }, 50, 0);
  });

  it("renders the honest empty battlecards view and its filtered Studio destination", async () => {
    const output = await html(await BattlecardsPage());
    expect(output).toContain("No competitor battlecard observations recorded yet");
    expect(output).toContain("0 items");
    expect(output).toContain('href="/studio?kind=competitor_battlecard"');
    expect(mocks.artifacts).toHaveBeenCalledWith({}, "pilot-tenant", { kind: "competitor_battlecard" }, 50, 0);
  });

  it("reuses artifact statuses and Studio links when battlecards become available", async () => {
    mocks.artifacts.mockResolvedValue({ items: [{ id: row(1).id, kind: "competitor_battlecard", status: "lint_failed",
      period_start: "2026-10-01", period_end: "2026-10-07", generated_at: new Date("2026-10-07T12:00:00Z"), approved_at: null }], total: 1 });
    const output = await html(await BattlecardsPage());
    expect(output).toContain("Did not pass checks");
    expect(output).toContain(`href="/studio/${row(1).id}"`);
    expect(output).toContain("Nothing is approved or published without you.");
  });

  it("does not query either data source without a tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    for (const page of [CitationPage(props()), BattlecardsPage()]) expect(await html(await page)).toContain("No brand available");
    expect(mocks.findings).not.toHaveBeenCalled();
    expect(mocks.artifacts).not.toHaveBeenCalled();
  });

  it("does not turn a later scan failure into an empty discovery result", async () => {
    records = Array.from({ length: 51 }, (_, index) => row(index + 1));
    mocks.findings.mockRejectedValueOnce(new Error("query failed"));
    await expect(CitationPage(props())).rejects.toThrow("query failed");
    mocks.findings.mockRejectedValueOnce(new Error("typed query failed"));
    await expect(CitationPage(props({ findingType: discovery }))).rejects.toThrow("typed query failed");
  });

  it("propagates battlecard query failures", async () => {
    mocks.artifacts.mockRejectedValueOnce(new Error("artifact query failed"));
    await expect(html(await BattlecardsPage())).rejects.toThrow("artifact query failed");
  });

  it("activates the existing GEO sidebar group", () => {
    expect(renderToStaticMarkup(<Sidebar />)).toMatch(/href="\/ai\/citation-tracking"[^>]*>GEO · AI visibility/);
  });
});
