import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import KeywordPage, { dynamic as keywordDynamic } from "@/app/search/keyword-research/page";
import RankPage, { dynamic as rankDynamic } from "@/app/search/rank-tracking/page";
import CompetitorPage, { dynamic as competitorDynamic } from "@/app/search/competitor-benchmark/page";
import SearchAnalyticsPage from "@/app/search-analytics/page";
import { SearchNav } from "@/components/SearchNav";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), dimensions: vi.fn(), series: vi.fn(), findings: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/metrics-data", () => ({ fetchMetricDimensions: mocks.dimensions, fetchMetricSeriesWithDimensions: mocks.series }));
vi.mock("@/lib/findings-data", () => ({ fetchFindingsList: mocks.findings }));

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
const keywords = ["seo", "phone", "watch", "lkjhgfvbnm"];
const id = "00000000-0000-4000-8000-000000000001";
function finding(taskId: string, findingType: string, identifier = id) {
  return { id: identifier, task_id: taskId, finding_type: findingType, severity: "info", entity_url: null,
    first_seen_at: new Date("2026-10-01T12:00:00Z"), last_seen_at: new Date("2026-10-07T12:00:00Z"), resolved_at: null };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.dimensions.mockImplementation(async (_db, _tenant, key) => key === "keyword_search_volume" ? keywords.map(keyword => ({ dimensions_hash: keyword, dimensions: { keyword } })) : []);
  mocks.series.mockImplementation(async (_db, _tenant, _key, _limit, hash) => [
    { period_date: "2026-10-02", value: "120.000000", dimensions: { keyword: hash, cpc: hash === "lkjhgfvbnm" ? null : 0, competition: "LOW" } },
    { period_date: "2026-09-25", value: "110.000000", dimensions: { keyword: hash, cpc: hash === "lkjhgfvbnm" ? null : 1.25, competition: "HIGH" } },
  ]);
  mocks.findings.mockImplementation(async (_db, _tenant, filters) => filters.taskId === "keyword-research" ? {
    items: [finding("keyword-research", "keyword_opportunity"), finding("keyword-research", "keyword_opportunity", "00000000-0000-4000-8000-000000000002")], total: 2,
  } : { items: [], total: 0 });
});

function props(query: FindingsSearchParams = {}) { return { searchParams: Promise.resolve(query) }; }

describe("Search intelligence workspace", () => {
  it("keeps all three routes dynamic", () => {
    expect([keywordDynamic, rankDynamic, competitorDynamic]).toEqual(Array(3).fill("force-dynamic"));
  });

  it("discovers all four keyword hashes and fetches eight observations without mixing or hiding keywords", async () => {
    const output = await html(KeywordPage(props()));
    expect(mocks.dimensions).toHaveBeenCalledWith({}, "pilot-tenant", "keyword_search_volume");
    for (const keyword of keywords) {
      expect(mocks.series).toHaveBeenCalledWith({}, "pilot-tenant", "keyword_search_volume", 90, keyword);
      expect(output).toContain(`<h3 id="metric-keyword_search_volume-${keyword}">${keyword}</h3>`);
    }
    expect(mocks.series).toHaveBeenCalledTimes(4);
    expect(output.match(/<svg /g)).toHaveLength(4);
    expect(output.match(/<circle /g)).toHaveLength(8);
    expect(output).toContain("2 findings");
    expect(output.match(/href="\/findings\//g)).toHaveLength(2);
    expect(output).toContain("No CPC data available");
    expect(output).toContain("LOW");
    expect(output).toContain("HIGH");
    expect(output).toContain("1.25");
    expect(output).toContain("Cost per click is shown without a currency.");
    expect(output).not.toContain("$1.25");
    expect(output).toContain("lines connect consecutive days only");
  });

  it("deduplicates dimension hashes while preserving changing CPC/competition per observation", async () => {
    mocks.dimensions.mockResolvedValue([
      { dimensions_hash: "seo", dimensions: { keyword: "seo", cpc: 1.25, competition: "HIGH" } },
      { dimensions_hash: "seo", dimensions: { keyword: "seo", cpc: 0, competition: "LOW" } },
    ]);
    const output = await html(KeywordPage(props()));
    expect(mocks.series).toHaveBeenCalledTimes(1);
    expect(output.match(/<svg /g)).toHaveLength(1);
    expect(output).toContain("1.25");
    expect(output).toContain("LOW");
    expect(output).toContain("HIGH");
  });

  it.each([
    [RankPage, "rank-tracking", "No rank tracking results yet", ["serp_rank_position"]],
    [CompetitorPage, "competitor-serp-benchmark", "No competitor benchmark results yet", ["serp_rank_position", "serp_share_of_voice"]],
  ] as const)("shows the full honest empty findings and metric state", async (page, taskId, empty, keys) => {
    const output = await html(page(props()));
    expect(mocks.findings).toHaveBeenCalledWith({}, "pilot-tenant", { status: "all", severity: undefined, taskId }, 50, 0);
    expect(output).toContain(empty);
    for (const key of keys) {
      expect(mocks.dimensions).toHaveBeenCalledWith({}, "pilot-tenant", key);
      // The figure is named by its label; its stored key appears only in element ids, never as text.
      expect(output).toContain("No readings yet");
      expect(output.replace(/<[^>]+>/g, " "), key).not.toContain(key);
    }
    expect(mocks.series).not.toHaveBeenCalled();
    expect(output).not.toContain("<svg");
    expect(output).not.toContain("<circle");
  });

  it("uses task IDs to keep identical keyword_not_ranked types in separate findings lists", async () => {
    mocks.findings.mockImplementation(async (_db, _tenant, filters) => ({ items: [finding(filters.taskId, "keyword_not_ranked")], total: 1 }));
    for (const [page, taskId, label] of [[RankPage, "rank-tracking", "Rank tracking"], [CompetitorPage, "competitor-serp-benchmark", "Competitor benchmark"]] as const) {
      const output = await html(page(props({ taskId: "keyword-research", page: "2", status: "resolved", severity: "info" })));
      expect(mocks.findings).toHaveBeenLastCalledWith({}, "pilot-tenant", { status: "resolved", severity: "info", taskId }, 50, 50);
      // The check is named in plain words; the internal task name never reaches the page.
      expect(output).toContain(`<td>${label}</td>`);
      expect(output).not.toContain(`<code>${taskId}</code>`);
    }
  });

  it("discovers future SERP series without guessing domains or source-task ownership", async () => {
    mocks.dimensions.mockResolvedValue([{ dimensions_hash: "real-recorded-hash", dimensions: { keyword: "recorded keyword", domain: "competitor.test" } }]);
    mocks.series.mockResolvedValue([{ period_date: "2026-10-02", value: "4", dimensions: { keyword: "recorded keyword", domain: "competitor.test" } }]);
    const output = await html(RankPage(props()));
    expect(mocks.series).toHaveBeenCalledWith({}, "pilot-tenant", "serp_rank_position", 90, "real-recorded-hash");
    expect(output).toContain("competitor.test");
    expect(output).toContain("shared by rank tracking and the competitor benchmark");
  });

  it("does not bypass scoping when discovery returns an empty hash", async () => {
    mocks.dimensions.mockResolvedValue([{ dimensions_hash: "", dimensions: {} }]);
    await expect(html(KeywordPage(props()))).rejects.toThrow("no usable hash");
    expect(mocks.series).not.toHaveBeenCalled();
  });

  it("renders a discovered keyword with no observations honestly", async () => {
    mocks.dimensions.mockResolvedValue([{ dimensions_hash: "seo", dimensions: { keyword: "seo" } }]);
    mocks.series.mockResolvedValue([]);
    const output = await html(KeywordPage(props()));
    expect(output).toContain("No readings for this figure yet.");
    expect(output).toContain("Cost per click and competition have no dated readings.");
  });

  it("does not query findings or metrics without a tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(KeywordPage(props()))).toContain("No brand available");
    expect(mocks.dimensions).not.toHaveBeenCalled();
    expect(mocks.findings).not.toHaveBeenCalled();
  });

  it.each(["dimensions", "series", "findings"] as const)("propagates %s query errors", async key => {
    mocks[key].mockRejectedValueOnce(new Error(`${key} query failed`));
    await expect(html(KeywordPage(props()))).rejects.toThrow(`${key} query failed`);
  });

  it("connects the existing Search analytics page with all new modules", () => {
    const navigation = SearchAnalyticsPage().props.navigation;
    expect(navigation.type).toBe(SearchNav);
    const output = renderToStaticMarkup(<SearchNav current="analytics" />);
    for (const href of ["/search-analytics", "/search/keyword-research", "/search/rank-tracking", "/search/competitor-benchmark"]) expect(output).toContain(`href="${href}"`);
    expect(output.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
