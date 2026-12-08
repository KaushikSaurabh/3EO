import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkQueuePage from "./page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), summary: vi.fn(), findings: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/findings-data", () => ({ fetchWorkQueueSummary: mocks.summary, fetchFindingsList: mocks.findings }));

const group = (over: object) => ({ type: "sitemap_gsc_error", taskId: "sitemap-review", area: "SEO", count: 1, urgent: true, urgentCount: 1, idea: false, newThisWeek: 1, sample: false, pages: ["https://example.test/sitemap.xml"], ...over });
// The page returns the shared list page, itself an async component, which static rendering cannot await on its own.
const render = async (query = {}) => {
  const element = await WorkQueuePage({ searchParams: Promise.resolve(query) });
  return renderToStaticMarkup(await (element.type as (props: unknown) => Promise<React.ReactElement>)(element.props));
};
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role: "viewer" });
  mocks.summary.mockResolvedValue({ resolvedLast30Days: 2, groups: [
    group({}),
    group({ type: "ai_discovery_file_missing", taskId: "ai-discovery-files-audit", area: "AEO", count: 15, urgent: false, urgentCount: 0, newThisWeek: 0, pages: ["https://example.test/llms.txt", "https://example.test/ai/faq.json", "not a web address"] }),
    group({ type: "keyword_opportunity", taskId: "keyword-research", area: "SEO", count: 3, urgent: false, urgentCount: 0, idea: true, newThisWeek: 0, sample: true, pages: [] }),
  ] });
  mocks.findings.mockResolvedValue({ total: 1, items: [{ id: "f1", task_id: "sitemap-review", finding_type: "sitemap_gsc_error", severity: "error", entity_url: null, first_seen_at: new Date("2026-12-01T00:00:00Z"), last_seen_at: new Date("2026-12-07T00:00:00Z"), resolved_at: null }] });
});

describe("Work queue", () => {
  it("opens with the queue in numbers, and counts ideas apart from issues", async () => {
    const page = text(await render());
    expect(page).toContain("16 open issues, 1 urgent, and 3 ideas to grow.");
    expect(page).toContain("Open issues 16 2 kinds of issue");
    expect(page).toContain("Urgent 1");
    expect(page).toContain("New this week 1");
    expect(page).toContain("Resolved 2 In the last 30 days");
    expect(page).toContain("Search (SEO) 1");
    expect(page).toContain("Answers (AEO) 15");
  });

  it("gives each kind of issue its reason, its fix, the places affected and a link to all of them", async () => {
    const html = await render();
    const page = text(html);
    expect(page).toContain("Urgent: Google Search Console reports an error on the sitemap 1 place · SEO · 1 new this week");
    expect(page).toContain("Google found the sitemap but could not process part of it.");
    expect(page).toContain("How to fix it Open Sitemaps in Google Search Console");
    expect(page).toContain("An AI discovery file is missing 15 places · AEO See all 15");
    expect(page).toContain("and 12 more");
    expect(html).toContain('href="/opportunities?findingType=ai_discovery_file_missing#all"');
    expect(html).toContain('href="https://example.test/llms.txt"');
    expect(html).not.toContain('href="not a web address"');
    expect(page).toContain("A keyword worth targeting 3 ideas from Keyword research Sample data");
  });

  it("leaves score and pause records out of the list, and never shows internal names", async () => {
    const page = text(await render());
    expect(mocks.findings.mock.calls[0]![2].excludeTypes).toEqual(["tier_c_spend_blocked", "health_score_factors"]);
    for (const banned of ["sitemap-review", "sitemap_gsc_error", "ai-discovery-files-audit", "keyword_opportunity", "Entity URL", "tenant", "$"]) expect(page, banned).not.toContain(banned);
  });

  it("keeps the full list folded until a filter is used", async () => {
    expect(await render()).toContain('<details class="queue-list"><summary>Show the full list</summary>');
    const filtered = await render({ findingType: "sitemap_gsc_error" });
    expect(filtered).toContain('<details class="queue-list" open="">');
    expect(filtered.replace(/<[^>]+>/g, " ")).toContain("1 item");
  });

  it("an empty queue still reads as a page", async () => {
    mocks.summary.mockResolvedValue({ resolvedLast30Days: 0, groups: [] });
    mocks.findings.mockResolvedValue({ total: 0, items: [] });
    const page = text(await render());
    expect(page).toContain("Work queue No open issues. Open issues 0");
    expect(page).toContain("No open issues on the site.");
    expect(page).toContain("No new ideas right now.");
    expect(page).not.toContain("NaN");
  });

  it("no accessible brand queries nothing", async () => {
    mocks.tenant.mockResolvedValue(null);
    await render();
    expect(mocks.summary).not.toHaveBeenCalled();
    expect(mocks.findings).not.toHaveBeenCalled();
  });
});
