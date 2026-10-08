import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BacklinksPage, { dynamic } from "@/app/backlinks/page";
import StudioArtifactPage from "@/app/studio/[id]/page";
import { Sidebar } from "@/components/Sidebar";

const mocks = vi.hoisted(() => ({ metrics: vi.fn(), artifacts: vi.fn(), detail: vi.fn(), tenant: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/metrics-data", () => ({ fetchMetricSeriesWithDimensions: mocks.metrics }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.artifacts, fetchArtifactDetail: mocks.detail }));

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

const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  // Synthetic test-only observations; this suite never queries production.
  mocks.metrics.mockResolvedValue([
    { period_date: "2026-10-02", value: "335381.000000", dimensions: { rank: 51, referringDomains: 2983, backlinksSpamScore: 15 } },
    { period_date: "2026-09-25", value: "330000.000000", dimensions: { rank: 50, referringDomains: 2900, backlinksSpamScore: 14 } },
  ]);
  mocks.artifacts.mockResolvedValue({ items: [1, 2].map(index => ({
    id: index === 1 ? id : "00000000-0000-4000-8000-000000000002",
    kind: "backlink_list", status: "pending_review", period_start: "2026-09-25", period_end: "2026-10-02",
    generated_at: new Date("2026-10-02T12:00:00Z"), approved_at: null,
  })), total: 2 });
});

describe("Backlinks workspace", () => {
  it("renders exactly the two stored summary snapshots with all bundled fields and UTC dates", async () => {
    expect(dynamic).toBe("force-dynamic");
    const output = await html(await BacklinksPage());
    expect(mocks.metrics).toHaveBeenCalledWith({}, "pilot-tenant", "backlinks_summary", 90);
    expect(output).toContain("2 recorded snapshots");
    const table = output.match(/<table[^>]*backlinks-snapshot-table[^>]*>([\s\S]*?)<\/table>/)?.[1];
    expect(table?.match(/<tr>/g)).toHaveLength(3); // Header + two observations only.
    for (const value of ["335,381", "330,000", "2,983", "2,900", "51", "50", "15", "14", "2 Oct 2026", "25 Sept 2026"]) expect(table).toContain(value);
    expect(output).not.toContain("<svg");
    expect(output).not.toContain("% growth");
    expect(output).toContain("Missing dates are not treated as zero");
  });

  it("lists both pending-review artifacts and links to Studio's existing review and kind filter", async () => {
    const output = await html(await BacklinksPage());
    expect(mocks.artifacts).toHaveBeenCalledWith({}, "pilot-tenant", { kind: "backlink_list" }, 50, 0);
    expect(output.match(/Pending review/g)).toHaveLength(2);
    expect(output).toContain(`href="/studio/${id}"`);
    expect(output).toContain('href="/studio?kind=backlink_list"');
    expect(output).toContain("Read-only review.");
  });

  it("reuses Studio's structured payload table for null-content backlink lists", async () => {
    mocks.detail.mockResolvedValue({
      id, run_id: "test-run", kind: "backlink_list", status: "pending_review", content: null,
      storage_ref: JSON.stringify({ target: "example.test", fetchedAt: "2026-10-02T12:00:00Z", items: [{
        urlFrom: "https://source.test/article", urlTo: "https://example.test/page", anchor: "Test link",
        dofollow: false, firstSeen: "2026-09-25", lastSeen: "2026-10-02", domainFromRank: 42,
        backlinkSpamScore: 0, isNew: true, isLost: false,
      }] }), attempt_count: 1, lint_output: null, approved_at: null,
      generated_at: new Date("2026-10-02T12:00:00Z"), period_start: "2026-09-25", period_end: "2026-10-02",
    });
    const output = await html(await StudioArtifactPage({ params: Promise.resolve({ id }) }));
    expect(mocks.detail).toHaveBeenCalledWith({}, "pilot-tenant", id);
    expect(output).toContain("Recorded payload");
    expect(output).toContain("studio-payload-table");
    expect(output).toContain('href="https://source.test/article"');
    expect(output).toContain("Test link");
    expect(output).not.toContain("Drafted content");
  });

  it("renders independent honest empty states for missing summaries and artifacts", async () => {
    mocks.metrics.mockResolvedValue([]);
    mocks.artifacts.mockResolvedValue({ items: [], total: 0 });
    const output = await html(await BacklinksPage());
    expect(output).toContain("No backlink summary snapshots recorded");
    expect(output).toContain("No backlink lists recorded");
    expect(output).not.toContain("backlinks-snapshot-table");
    expect(output).not.toContain("335,381");
  });

  it("keeps a single snapshot honest and distinguishes missing or invalid fields from recorded zero", async () => {
    mocks.metrics.mockResolvedValue([{ period_date: "2026-10-02", value: "0", dimensions: { rank: null, referringDomains: "", backlinksSpamScore: 0 } }]);
    const output = await html(await BacklinksPage());
    expect(output).toContain("1 recorded snapshot");
    expect(output).not.toContain("1 recorded snapshots");
    expect(output).toContain("Not recorded");
    expect(output).toContain("Invalid recorded value");
    const table = output.match(/<table[^>]*backlinks-snapshot-table[^>]*>([\s\S]*?)<\/table>/)?.[1];
    expect(table?.match(/<td>0<\/td>/g)).toHaveLength(2);
  });

  it("does not query tenant data when no tenant exists", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(await BacklinksPage())).toContain("No tenant found");
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(mocks.artifacts).not.toHaveBeenCalled();
  });

  it.each(["metrics", "artifacts"] as const)("propagates a %s query failure without showing a clean empty result", async key => {
    mocks[key].mockRejectedValueOnce(new Error(`${key} query failed`));
    await expect(BacklinksPage()).rejects.toThrow(`${key} query failed`);
  });

  it("makes the existing SEO Backlinks sidebar entry a real destination", async () => {
    expect(await html(<Sidebar />)).toMatch(/href="\/backlinks"[^>]*>SEO · Backlinks/);
  });
});
