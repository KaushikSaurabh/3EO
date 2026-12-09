import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BacklinksPage, { dynamic } from "@/app/backlinks/page";
import StudioArtifactPage from "@/app/studio/[id]/page";
import { Sidebar } from "@/components/Sidebar";

const mocks = vi.hoisted(() => ({ dimensions: vi.fn(), series: vi.fn(), artifacts: vi.fn(), detail: vi.fn(), tenant: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/metrics-data", () => ({ fetchMetricDimensions: mocks.dimensions, fetchMetricSeriesWithDimensions: mocks.series }));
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
const TWO_POINTS = [
  { period_date: "2026-10-02", value: "335381.000000", dimensions: { rank: 51, referringDomains: 2983, backlinksSpamScore: 15 } },
  { period_date: "2026-09-25", value: "330000.000000", dimensions: { rank: 50, referringDomains: 2900, backlinksSpamScore: 14 } },
];
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  // Synthetic test-only observations; this suite never queries production.
  // backlinks_summary's real dimensions_hash is "none" (confirmed live) -
  // a single undimensioned series, not a real series name.
  mocks.dimensions.mockResolvedValue([{ dimensions_hash: "none", dimensions: TWO_POINTS[0].dimensions }]);
  mocks.series.mockResolvedValue(TWO_POINTS);
  mocks.artifacts.mockResolvedValue({ items: [1, 2].map(index => ({
    id: index === 1 ? id : "00000000-0000-4000-8000-000000000002",
    kind: "backlink_list", status: "pending_review", period_start: "2026-09-25", period_end: "2026-10-02",
    generated_at: new Date("2026-10-02T12:00:00Z"), approved_at: null,
  })), total: 2 });
});

describe("Backlinks workspace", () => {
  it("renders the real metric+chart shape with the latest value and supporting dimension fields", async () => {
    expect(dynamic).toBe("force-dynamic");
    const output = await html(await BacklinksPage());
    expect(mocks.dimensions).toHaveBeenCalledWith({}, "pilot-tenant", "backlinks_summary");
    expect(mocks.series).toHaveBeenCalledWith({}, "pilot-tenant", "backlinks_summary", 90, "none");
    // Round 014: uses the shared SearchMetricSeries/MetricTrend shape, not
    // a bespoke table - a real chart is expected here now (round 007's
    // "no chart for sparse data" call is deliberately reversed this round).
    expect(output).toContain("<svg");
    expect(output).toContain("335,381");
    expect(output).toContain("Total backlinks");
    expect(output).not.toContain("Series none");
    for (const [label, value] of [["Rank", "51"], ["Referring Domains", "2,983"], ["Backlinks Spam Score", "15"]]) {
      expect(output).toMatch(new RegExp(`<dt[^>]*>${label}</dt><dd>${value}`));
    }
    expect(output).toContain("View all 2 readings");
  });

  it("lists both pending-review artifacts and links to Studio's existing review and kind filter", async () => {
    const output = await html(await BacklinksPage());
    expect(mocks.artifacts).toHaveBeenCalledWith({}, "pilot-tenant", { kind: "backlink_list" }, 50, 0);
    // Backlink lists are figures, not drafts: they read "For reference" and never "Ready for your review".
    expect(output.match(/For reference/g)).toHaveLength(2);
    expect(output).not.toContain("Ready for your review");
    expect(output).toContain(`href="/studio/${id}"`);
    expect(output).toContain('href="/studio?kind=backlink_list"');
    expect(output).toContain("Nothing is approved or published without you.");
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
    expect(output).toContain("Links pointing to example.test");
    expect(output).toContain('href="https://source.test/article"');
    expect(output).toContain("Test link");
    expect(output).toContain("No ranking credit"); // dofollow: false, said in words
    expect(output).toContain(">New<");
    expect(output).not.toContain("Sample data"); // only shown when the artifact says so
    expect(output).not.toContain("Drafted content");
  });

  it("renders independent honest empty states for missing summaries and artifacts", async () => {
    mocks.dimensions.mockResolvedValue([]);
    mocks.artifacts.mockResolvedValue({ items: [], total: 0 });
    const output = await html(await BacklinksPage());
    expect(output).toContain("No readings yet");
    expect(output.replace(/<[^>]+>/g, " ")).not.toContain("backlinks_summary");
    expect(output).toContain("No backlink lists yet");
    expect(mocks.series).not.toHaveBeenCalled();
    expect(output).not.toContain("335,381");
  });

  it("distinguishes missing, null and recorded-zero dimension fields instead of hiding them", async () => {
    mocks.dimensions.mockResolvedValue([{ dimensions_hash: "none", dimensions: { rank: null, referringDomains: 0 } }]);
    mocks.series.mockResolvedValue([{ period_date: "2026-10-02", value: "0", dimensions: { rank: null, referringDomains: 0 } }]);
    const output = await html(await BacklinksPage());
    expect(output).toMatch(/<dt[^>]*>Rank<\/dt><dd><span class="finding-muted">No value recorded<\/span>/);
    expect(output).toMatch(/<dt[^>]*>Referring Domains<\/dt><dd>0/);
    // backlinksSpamScore absent from this point's dimensions entirely -
    // must read as genuinely missing, not silently rendered as 0/empty.
    expect(output).not.toContain("Backlinks Spam Score");
  });

  it("does not query tenant data when no tenant exists", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(await BacklinksPage())).toContain("No brand available");
    expect(mocks.dimensions).not.toHaveBeenCalled();
    expect(mocks.artifacts).not.toHaveBeenCalled();
  });

  it.each(["dimensions", "artifacts"] as const)("propagates a %s query failure without showing a clean empty result", async key => {
    mocks[key].mockRejectedValueOnce(new Error(`${key} query failed`));
    // "dimensions" fails inside SearchMetricSeries, nested one level below
    // BacklinksPage's own body (unlike "artifacts", awaited directly) - the
    // IIFE ensures either rejection point becomes a rejected promise
    // expect().rejects can catch, instead of throwing through the test body.
    await expect((async () => html(await BacklinksPage()))()).rejects.toThrow(`${key} query failed`);
  });

  it("makes the existing SEO Backlinks sidebar entry a real destination", async () => {
    expect(await html(<Sidebar />)).toMatch(/href="\/backlinks"[^>]*>SEO · Backlinks/);
  });
});
