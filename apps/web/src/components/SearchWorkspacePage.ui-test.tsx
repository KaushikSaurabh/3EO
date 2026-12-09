import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import KeywordPage, { dynamic as keywordDynamic } from "@/app/search/keyword-research/page";
import RankPage, { dynamic as rankDynamic } from "@/app/search/rank-tracking/page";
import CompetitorPage, { dynamic as competitorDynamic } from "@/app/search/competitor-benchmark/page";
import { SearchNav } from "@/components/SearchNav";
import { SearchWorkspacePage } from "@/components/SearchWorkspacePage";
import { groupSeries } from "@/lib/search-workspace-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), workspace: vi.fn(), findings: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/search-workspace-data", async (original) => ({ ...(await original<object>()), fetchSearchWorkspace: mocks.workspace }));
vi.mock("@/lib/findings-data", () => ({ fetchFindingsList: mocks.findings }));

const row = (metric_key: string, hash: string, day: string, value: number, dimensions: unknown) => ({ metric_key, dimensions_hash: hash, day, value, dimensions });
const VOLUMES = [
  row("keyword_search_volume", "h-seo", "2026-11-27", 90500, { keyword: "seo", cpc: 20, competition: "LOW" }),
  row("keyword_search_volume", "h-seo", "2026-12-04", 74000, JSON.stringify({ keyword: "seo", cpc: 29.23, competition: "LOW" })),
  row("keyword_search_volume", "h-phone", "2026-12-04", 673000, { keyword: "phone", cpc: null, competition: "MEDIUM" }),
];
const SCHEDULE = { howOften: "weekly", lastRun: new Date("2026-12-04T16:00:00Z"), nextRun: new Date("2026-12-11T16:00:00Z") };
const WORKSPACE = { series: groupSeries(VOLUMES), schedule: SCHEDULE, keywords: ["UGC NET exam changes", "NIRF ranking methodology"], competitors: ["theprint.in"] };
const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const render = async (module: "keywords" | "ranks" | "competitors") => renderToStaticMarkup(await SearchWorkspacePage({ module }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand", role: "viewer" });
  mocks.workspace.mockResolvedValue(WORKSPACE);
  mocks.findings.mockResolvedValue({ items: [], total: 0 });
});

describe("readings grouped per keyword", () => {
  it("makes one series per keyword, oldest reading first, biggest latest figure on top", () => {
    const series = groupSeries(VOLUMES);
    expect(series.map((s) => s.name)).toEqual(["phone", "seo"]);
    expect(series[1]!.points).toEqual([{ date: "2026-11-27", value: 90500 }, { date: "2026-12-04", value: 74000 }]);
    // The newest reading's own cost and competition, read from text or from an object.
    expect(series[1]!.latest).toEqual({ date: "2026-12-04", value: 74000, costPerClick: 29.23, competition: "LOW" });
    expect(series[0]!.latest.costPerClick).toBeNull();
  });
  it("keeps one reading per day and ignores a value that is not a number", () => {
    const series = groupSeries([row("serp_rank_position", "h", "2026-12-01", 12, { keyword: "k" }), row("serp_rank_position", "h", "2026-12-01", 9, { keyword: "k" }), row("serp_rank_position", "h", "2026-12-02", Number.NaN, { keyword: "k" })]);
    expect(series).toHaveLength(1);
    expect(series[0]!.points).toEqual([{ date: "2026-12-01", value: 9 }]);
  });
  it("copes with readings that carry no usable detail", () => {
    for (const dimensions of [null, "not json", [], 7]) expect(groupSeries([row("m", "none", "2026-12-01", 1, dimensions)])[0]!.name).toBeNull();
  });
});

describe("research pages", () => {
  it("are dynamic and each reads its own check and figures", async () => {
    expect([keywordDynamic, rankDynamic, competitorDynamic]).toEqual(["force-dynamic", "force-dynamic", "force-dynamic"]);
    for (const [Page, taskId, metricKeys] of [[KeywordPage, "keyword-research", ["keyword_search_volume"]], [RankPage, "rank-tracking", ["serp_rank_position"]], [CompetitorPage, "competitor-serp-benchmark", ["serp_share_of_voice", "serp_rank_position"]]] as const) {
      renderToStaticMarkup(await (Page({ searchParams: Promise.resolve({}) }) as unknown as { type: (props: unknown) => Promise<React.ReactElement>; props: unknown }).type((Page({ searchParams: Promise.resolve({}) }) as unknown as { props: unknown }).props));
      expect(mocks.workspace).toHaveBeenLastCalledWith({}, "pilot-tenant", { taskId, metricKeys });
      expect(mocks.findings).toHaveBeenLastCalledWith({}, "pilot-tenant", { status: "open", taskId }, 8, 0);
    }
  });

  it("Keyword research leads with the figures, then one row per keyword", async () => {
    const html = await render("keywords");
    const page = flat(html);
    expect(page).toContain("Keyword research Sample data");
    expect(page).toContain("These figures are sample data, not real measurements, so do not act on them.");
    expect(page).toContain("Keywords watched 2 Set in Brand settings");
    expect(page).toContain("Searches a month, all keywords 747,000 Most searched: phone");
    expect(page).toContain("Last checked 4 Dec 2026 Newest figures: 4 Dec 2026");
    expect(page).toContain("Next check 11 Dec 2026 Runs weekly");
    expect(page).toContain("phone 673,000 One reading so far No data Medium 4 Dec 2026");
    expect(page).toContain("seo 74,000 16,500 fewer 29.23 Low 4 Dec 2026");
    expect(page).toContain("UGC NET exam changes");
    // Stored names never reach the page as text.
    expect(page).not.toMatch(/keyword_search_volume|h-seo|keyword-research|dimension/i);
  });

  it("Rank tracking says plainly when no position has been measured, without inventing figures", async () => {
    mocks.workspace.mockResolvedValue({ ...WORKSPACE, series: [] });
    const page = flat(await render("ranks"));
    expect(page).toContain("On the first page of Google No data Shown once a position is measured");
    expect(page).toContain("No position has been measured for the target keywords yet.");
    expect(page).toContain("Last checked 4 Dec 2026 No figures yet");
    expect(page).toContain("Nothing is open from this check.");
    expect(page).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("Rank tracking treats a smaller position as better", async () => {
    mocks.workspace.mockResolvedValue({ ...WORKSPACE, series: groupSeries([
      row("serp_rank_position", "a", "2026-11-27", 14, { keyword: "ugc net" }), row("serp_rank_position", "a", "2026-12-04", 8.4, { keyword: "ugc net" }),
      row("serp_rank_position", "b", "2026-11-27", 20, { keyword: "nirf" }), row("serp_rank_position", "b", "2026-12-04", 31, { keyword: "nirf" }),
    ]) });
    const page = flat(await render("ranks"));
    expect(page).toContain("On the first page of Google 1 Of 2 with a position");
    expect(page).toContain("ugc net 8.4 5.6 places higher");
    expect(page).toContain("nirf 31.0 11.0 places lower");
  });

  it("Competitor benchmark lists the competitors watched and what the check found", async () => {
    mocks.workspace.mockResolvedValue({ ...WORKSPACE, series: [] });
    mocks.findings.mockResolvedValue({ total: 12, items: [{ id: "f1", task_id: "competitor-serp-benchmark", finding_type: "keyword_opportunity", severity: "info", entity_url: null, first_seen_at: new Date("2026-12-01T00:00:00Z"), last_seen_at: new Date("2026-12-04T00:00:00Z"), resolved_at: null }] });
    const html = await render("competitors");
    const page = flat(html);
    expect(page).toContain("Competitors watched 1");
    expect(page).toContain("theprint.in");
    expect(page).toContain("A keyword worth targeting Whole site · last seen 4 Dec 2026 See it");
    expect(html).toContain('href="/findings/f1"');
    expect(page).toContain("See all 12 in the work queue");
  });

  it("reads nothing without a brand", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await render("keywords")).toContain("No brand available");
    expect(mocks.workspace).not.toHaveBeenCalled();
  });

  it("propagates a failed read instead of showing an empty page", async () => {
    mocks.workspace.mockRejectedValueOnce(new Error("readings query failed"));
    await expect(render("ranks")).rejects.toThrow("readings query failed");
  });

  it("links Search analytics and the three research pages from one navigation", () => {
    const output = renderToStaticMarkup(<SearchNav current="analytics" />);
    for (const href of ["/search-analytics", "/search/keyword-research", "/search/rank-tracking", "/search/competitor-benchmark"]) expect(output).toContain(`href="${href}"`);
    expect(output.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
