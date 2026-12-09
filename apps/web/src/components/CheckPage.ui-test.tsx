import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GscPage from "@/app/technical/gsc-health/page";
import SitemapPage from "@/app/technical/sitemap/page";
import LinksPage from "@/app/content/internal-links/page";
import HealthPage from "@/app/content/on-page-health/page";
import CrawlerPage from "@/app/answers/crawler-access/page";
import SchemaPage from "@/app/answers/schema-validation/page";
import DiscoveryPage from "@/app/answers/discovery-files/page";
import ImagesPage from "@/app/answers/image-alt-text/page";
import CitationSetupPage from "@/app/answers/citation-setup/page";
import SchemaDraftPage from "@/app/answers/schema-generation/page";
import AltDraftPage from "@/app/answers/alt-text-generation/page";
import DirectDraftPage from "@/app/answers/direct-answer-optimization/page";
import CitationPage from "@/app/ai/citation-tracking/page";
import BattlecardsPage from "@/app/ai/battlecards/page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), summary: vi.fn(), findings: vi.fn(), list: vi.fn(), breakdown: vi.fn(), schedule: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/findings-data", () => ({ fetchWorkQueueSummary: mocks.summary, fetchFindingsList: mocks.findings }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.list, fetchArtifactsStatusBreakdown: mocks.breakdown }));
vi.mock("@/lib/check-page-data", () => ({ fetchCheckSchedule: mocks.schedule }));

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    if (node.type.constructor.name !== "AsyncFunction") return node;
    return resolve(await (node.type as (props: unknown) => Promise<ReactNode>)(node.props));
  }
  return node.props.children === undefined ? node : cloneElement(node, undefined, await resolve(node.props.children));
}
type AnyPage = (props: { searchParams: Promise<Record<string, string>> }) => ReactNode | Promise<ReactNode>;
const render = async (Page: unknown, query: Record<string, string> = {}) => renderToStaticMarkup(await resolve(await (Page as AnyPage)({ searchParams: Promise.resolve(query) })));
const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const group = (type: string, over: Record<string, unknown> = {}) => ({ type, taskId: "sitemap-review", area: "SEO", count: 1, urgent: false, urgentCount: 0, idea: false, newThisWeek: 0, sample: false, pages: [], ...over });
const SCHEDULE = { howOften: "daily", lastRun: new Date("2026-12-08T16:00:00Z"), nextRun: new Date("2026-12-09T16:00:00Z") };
const draft = (n: number, status: string, month: string) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, kind: "content_health_triage", status, period_start: `2026-${month}-01`, period_end: `2026-${month}-${month === "09" ? "30" : "31"}`, generated_at: new Date(`2026-11-2${n}T10:00:00Z`), approved_at: null });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role: "viewer" });
  mocks.summary.mockResolvedValue({ groups: [], resolvedLast30Days: 0 });
  mocks.findings.mockResolvedValue({ items: [], total: 0 });
  mocks.list.mockResolvedValue({ items: [], total: 0 });
  mocks.breakdown.mockResolvedValue([]);
  mocks.schedule.mockResolvedValue(SCHEDULE);
});

describe("every check page reads its own check and nothing else", () => {
  it.each([
    [GscPage, "gsc-technical-health", "Google indexing health"],
    [SitemapPage, "sitemap-review", "Sitemap monitoring"],
    [LinksPage, "internal-linking-audit", "Internal links"],
    [CrawlerPage, "ai-crawler-audit", "AI crawler access"],
    [SchemaPage, "schema-validation", "Schema validation"],
    [DiscoveryPage, "ai-discovery-files-audit", "AI discovery files"],
    [ImagesPage, "image-alt-audit", "Image alt-text audit"],
    [CitationSetupPage, "ai-citation-setup-suggestion", "AI citation setup"],
    [CitationPage, "ai-citation-tracking", "AI citation tracking"],
  ] as const)("%# issue page for %s", async (Page, taskId, title) => {
    const html = await render(Page);
    expect(html).toContain(`<h1>${title}</h1>`);
    expect(mocks.summary).toHaveBeenCalledWith({}, "t1", expect.anything(), [taskId]);
    expect(mocks.schedule).toHaveBeenCalledWith({}, "t1", [taskId]);
    expect(mocks.findings).toHaveBeenCalledWith({}, "t1", expect.objectContaining({ taskId }), 50, 0);
    // The stored name of the check never reaches the page.
    expect(flat(html)).not.toContain(taskId);
  });

  it.each([
    [HealthPage, "content_health_triage", "On-page content health"],
    [SchemaDraftPage, "schema_json", "Schema generation"],
    [AltDraftPage, "image_alt_text", "Alt-text generation"],
    [DirectDraftPage, "direct_answer_suggestions", "Direct-answer optimization"],
    [BattlecardsPage, "competitor_battlecard", "Competitor battlecards"],
  ] as const)("%# draft page for %s", async (Page, kind, title) => {
    const html = await render(Page);
    expect(html).toContain(`<h1>${title}</h1>`);
    expect(mocks.list).toHaveBeenCalledWith({}, "t1", { kind }, 50, 0);
    expect(mocks.breakdown).toHaveBeenCalledWith({}, "t1", { kind });
    expect(flat(html)).not.toContain(kind);
  });

  it("no brand: says so and reads nothing", async () => {
    mocks.tenant.mockResolvedValue(null);
    for (const Page of [SitemapPage, HealthPage]) expect(await render(Page)).toContain("No brand available");
    for (const fn of [mocks.summary, mocks.findings, mocks.list, mocks.breakdown, mocks.schedule]) expect(fn).not.toHaveBeenCalled();
  });
});

describe("a check that finds issues", () => {
  it("leads with the figures, then what to fix with why and how, and keeps the list folded", async () => {
    mocks.summary.mockResolvedValue({ resolvedLast30Days: 2, groups: [
      group("sitemap_fetch_error", { urgent: true, urgentCount: 1, newThisWeek: 1, pages: ["https://example.com/sitemap.xml"] }),
      group("sitemap_not_submitted", { count: 3, pages: ["https://example.com/a", "https://example.com/b", "https://example.com/c"] }),
    ] });
    const html = await render(SitemapPage);
    const page = flat(html);
    expect(page).toContain("Open issues 4 2 kinds of issue");
    expect(page).toContain("Urgent 1 Fix these before anything else");
    expect(page).toContain("Resolved 2 In the last 30 days");
    expect(page).toContain("Last checked 8 Dec 2026 Next check 9 Dec 2026, runs daily");
    expect(page).toContain("What to fix");
    expect(page).toContain("Urgent: The sitemap cannot be fetched 1 place · 1 new this week");
    expect(page).toContain("Search engines and AI crawlers use the sitemap to find your pages");
    expect(page).toContain("The sitemap is not submitted to Google Search Console 3 places");
    expect(page).toContain("How to fix it");
    expect(html).toContain('href="https://example.com/sitemap.xml"');
    // The check's own page does not link to itself or repeat its area.
    expect(page).not.toContain("Open Sitemap monitoring");
    expect(html).toContain('<details class="queue-list"><summary>Show the full list</summary>');
    expect(html).toContain('href="/technical/sitemap?status=open#all"');
  });

  it("says plainly when everything passed, and when", async () => {
    const page = flat(await render(CrawlerPage));
    expect(page).toContain("Open issues 0 Everything checked is passing");
    expect(page).toContain("No open issues Everything this check looks at passed on 8 Dec 2026.");
    expect(page).not.toMatch(/NaN|undefined/);
  });

  it("does not claim a pass for a check that has never run or is not switched on", async () => {
    mocks.schedule.mockResolvedValue({ ...SCHEDULE, lastRun: null });
    const waiting = flat(await render(SitemapPage));
    expect(waiting).toContain("Open issues 0 Shown after the first check");
    expect(waiting).toContain("Not checked yet The first check runs on 9 Dec 2026.");
    expect(waiting).not.toContain("passed on");
    mocks.schedule.mockResolvedValue(null);
    const off = flat(await render(SitemapPage));
    expect(off).toContain("Last checked Not yet This check is not switched on");
    expect(off).toContain("This check is not switched on for this brand.");
  });

  it("offers the drafts prepared from the check", async () => {
    mocks.breakdown.mockResolvedValue([{ status: "pending_review", count: 3 }, { status: "approved", count: 1 }]);
    const html = await render(DiscoveryPage);
    expect(mocks.breakdown).toHaveBeenCalledWith({}, "t1", { kind: "direct_answer_suggestions" });
    expect(flat(html)).toContain("Direct-answer optimization drafts 3 ready for your review, 1 approved Review them");
    expect(html).toContain('href="/answers/direct-answer-optimization"');
  });

  it("opens the full list when a filter is used, and keeps the filter across pages", async () => {
    mocks.findings.mockResolvedValue({ total: 120, items: [{ id: "f1", task_id: "sitemap-review", finding_type: "sitemap_error", severity: "error", entity_url: null, first_seen_at: new Date("2026-12-01T00:00:00Z"), last_seen_at: new Date("2026-12-08T00:00:00Z"), resolved_at: null }] });
    const html = await render(SitemapPage, { status: "open", severity: "error", page: "2" });
    expect(mocks.findings).toHaveBeenCalledWith({}, "t1", expect.objectContaining({ status: "open", severity: "error", taskId: "sitemap-review" }), 50, 50);
    expect(html).toContain('<details class="queue-list" open="">');
    expect(html).toContain('href="/technical/sitemap?status=open&amp;severity=error&amp;page=3"');
    expect(html).toContain('href="/findings/f1"');
    expect(flat(html)).toContain("120 results · most recently seen first");
  });

  it("propagates a failed read instead of showing a clean page", async () => {
    mocks.summary.mockRejectedValueOnce(new Error("summary failed"));
    await expect(render(SitemapPage)).rejects.toThrow("summary failed");
  });
});

describe("AI citation tracking reports things to know, not faults", () => {
  const GROUPS = [
    group("ai_citation_content_gap", { taskId: "ai-citation-tracking", idea: true, count: 4, newThisWeek: 2 }),
    group("ai_citation_discovered_competitor", { taskId: "ai-citation-tracking", idea: true, count: 2 }),
  ];

  it("lists everything found under its plain names", async () => {
    mocks.summary.mockResolvedValue({ groups: GROUPS, resolvedLast30Days: 0 });
    const html = await render(CitationPage);
    const page = flat(html);
    expect(page).toContain("Results found 6 2 kinds");
    expect(page).toContain("New this week 2 First seen in the last 7 days");
    expect(page).toContain("What was found");
    expect(page).toContain("Content gaps 4 places");
    expect(page).toContain("Discovered competitors 2 places");
    expect(page).not.toMatch(/Open issues|Urgent|ai_citation/);
    expect(html).toContain('href="/ai/citation-tracking?status=open&amp;findingType=ai_citation_content_gap#all"');
  });

  it("Competitor discovery is the same check showing only the competitors named", async () => {
    mocks.summary.mockResolvedValue({ groups: GROUPS, resolvedLast30Days: 0 });
    const html = await render(CitationPage, { findingType: "ai_citation_discovered_competitor" });
    const page = flat(html);
    expect(html).toContain("<h1>Competitor discovery</h1>");
    expect(page).toContain("Results found 2 1 kind");
    expect(page).not.toContain("Content gaps 4 places");
    expect(mocks.findings).toHaveBeenCalledWith({}, "t1", expect.objectContaining({ findingType: "ai_citation_discovered_competitor", taskId: "ai-citation-tracking" }), 50, 0);
  });

  it("an unknown type in the address is ignored", async () => {
    await render(CitationPage, { findingType: "'; drop table findings; --" });
    expect(mocks.findings).toHaveBeenCalledWith({}, "t1", expect.objectContaining({ findingType: undefined }), 50, 0);
  });

  it("before the first run it says when that is", async () => {
    mocks.schedule.mockResolvedValue({ howOften: "weekly", lastRun: null, nextRun: new Date("2026-12-09T16:00:00Z") });
    const page = flat(await render(CitationPage));
    expect(page).toContain("Results found 0 Shown after the first check");
    expect(page).toContain("The first check runs on 9 Dec 2026.");
    expect(page).toContain("Next check 9 Dec 2026, runs weekly");
  });
});

describe("a page of drafts", () => {
  it("leads with the figures and offers the next drafts to open, by the period they cover", async () => {
    mocks.list.mockResolvedValue({ total: 3, items: [draft(6, "pending_review", "10"), draft(5, "pending_review", "09"), draft(4, "lint_failed", "08")] });
    mocks.breakdown.mockResolvedValue([{ status: "pending_review", count: 2 }, { status: "lint_failed", count: 1 }]);
    const html = await render(HealthPage);
    const page = flat(html);
    expect(page).toContain("Ready for your review 2 Open one to read it and approve it");
    expect(page).toContain("Approved 0");
    expect(page).toContain("Did not pass checks 1");
    expect(page).toContain("Last prepared 26 Nov 2026 3 drafts in all");
    expect(page).toContain("Review next October 2026 prepared 26 Nov 2026 Open it");
    expect(page).toContain("September 2026 prepared 25 Nov 2026");
    // A draft that did not pass its check is not offered for review.
    expect(html).not.toContain('href="/studio/00000000-0000-4000-8000-000000000004" class="findings-button"');
    expect(html).toContain('<details class="queue-list"><summary>Show all 3</summary>');
    expect(html).toContain('href="/studio?kind=content_health_triage"');
  });

  it("shows the checks the drafts answer, with their open issues", async () => {
    mocks.summary.mockImplementation(async (_db, _tenant, _exclude, taskIds: string[]) => ({ resolvedLast30Days: 0, groups: taskIds[0] === "ai-discovery-files-audit" ? [group("ai_file_missing", { count: 15 }), group("note", { idea: true, count: 9 })] : [] }));
    const html = await render(DirectDraftPage);
    const page = flat(html);
    expect(page).toContain("What these drafts answer");
    expect(page).toContain("AI discovery files 15 open issues");
    expect(page).toContain("AI crawler access no open issues");
    expect(html).toContain('href="/answers/discovery-files"');
  });

  it("says so when nothing has been prepared", async () => {
    const page = flat(await render(SchemaDraftPage));
    expect(page).toContain("Ready for your review 0 You are up to date");
    expect(page).toContain("Last prepared Not yet Prepared after the checks find something");
    expect(page).toContain("No draft has been prepared yet.");
    expect(page).not.toContain("Show all");
  });

  it("propagates a failed read", async () => {
    mocks.list.mockRejectedValueOnce(new Error("drafts failed"));
    await expect(render(BattlecardsPage)).rejects.toThrow("drafts failed");
  });
});
