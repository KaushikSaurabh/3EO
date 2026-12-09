import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OverviewPage from "./page";
import { periodFigure, pillarFactors, positionFigure, type OverviewData } from "@/lib/overview-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), overview: vi.fn(), extras: vi.fn(), activity: vi.fn(), articles: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/overview-data", async (original) => ({ ...(await original<object>()), fetchOverviewData: mocks.overview, fetchOverviewExtras: mocks.extras }));
vi.mock("@/lib/article-requests", async (original) => ({ ...(await original<object>()), fetchArticleUsage: mocks.articles }));
vi.mock("@/lib/activity-data", async (original) => ({ ...(await original<object>()), fetchActivityRaw: mocks.activity }));

const points = (values: number[]) => values.map((value, index) => ({ period_date: `2026-${index < 30 ? "12" : "11"}-${String(30 - (index % 30)).padStart(2, "0")}`, value: String(value) }));

const DATA: OverviewData = {
  tenant: { id: "t1", name: "Brand One" },
  health: {
    overall: 80, asOf: "2026-11-30",
    pillars: [
      { pillar: "SEO", score: 73, heldBackBy: "recent figures moving the wrong way", limited: false, parts: { issues: 90, trends: 40, current: 81.6 } },
      { pillar: "AEO", score: 81, heldBackBy: "open issues", limited: false, parts: null },
      { pillar: "GEO", score: 84, heldBackBy: "data that is out of date", limited: true, parts: null },
    ],
  },
  search: { impressions: { current: 498, previous: 202 }, clicks: { current: 7, previous: 9 }, position: { current: 10.4, previous: 14.3 }, through: "2026-12-05" },
  impressionsSeries: points([32, 40, 51]),
  pageSpeed: 71, pageSpeedAsOf: "2026-12-06",
  openIssues: 18,
  topIssues: [
    { type: "sitemap_gsc_error", title: "Google Search Console reports an error on the sitemap", why: "Google found the sitemap but could not process part of it.", fix: "Open Sitemaps in Google Search Console and read the error it lists.", count: 1, urgent: true, area: "SEO", href: "/technical/sitemap" },
    { type: "ai_discovery_file_missing", title: "An AI discovery file is missing", why: null, fix: null, count: 15, urgent: false, area: "AEO", href: "/answers/discovery-files" },
  ],
  latestReport: { id: "a-report", periodStart: "2026-11-01" },
};
const EXTRAS = {
  coverage: [
    { pillar: "SEO", items: [
      { label: "Sitemap monitoring", href: "/technical/sitemap", issues: 2, urgent: true, drafts: 0, checked: true, sample: false, firstCheck: null },
      { label: "Rank tracking", href: "/search/rank-tracking", issues: 0, urgent: false, drafts: 0, checked: true, sample: true, firstCheck: null },
    ] },
    { pillar: "AEO", items: [{ label: "Direct-answer optimization", href: "/answers/direct-answer-optimization", issues: 0, urgent: false, drafts: 3, checked: true, sample: false, firstCheck: null }] },
    { pillar: "GEO", items: [{ label: "AI citation tracking", href: "/ai/citation-tracking", issues: 0, urgent: false, drafts: 0, checked: false, sample: false, firstCheck: "2999-01-05" }] },
  ],
  vitals: { lcp: 4200, inp: 30, cls: 0.3 },
  charts: {
    clicks: [{ date: "2026-12-04", value: 1 }, { date: "2026-12-05", value: 2 }],
    position: [{ date: "2026-12-04", value: 14.2 }, { date: "2026-12-05", value: 9.5 }],
    clickRate: [{ date: "2026-12-04", value: 0.02 }, { date: "2026-12-05", value: 0.071 }],
    visits: [], phoneSpeed: [{ date: "2026-12-05", value: 68 }, { date: "2026-12-06", value: 71 }],
  },
};
const ACTIVITY = {
  timezone: "UTC", suspended: false, paidAllowance: 20, paidRunsThisMonth: 0, hasAnyRun: true,
  openIssues: 18, resolvedIssues: 2, pendingDrafts: 8, pendingReports: 6, approved: 3,
  runs: [{ id: "r1", status: "succeeded", startedAt: new Date(), finishedAt: new Date(), taskId: "sitemap-review", pillar: "SEO", tier: "A" }],
  newFindings: [], artifacts: [], paused: [], schedules: [],
};

const render = async () => renderToStaticMarkup(await OverviewPage());
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role: "viewer" });
  mocks.overview.mockResolvedValue(DATA);
  mocks.activity.mockResolvedValue(ACTIVITY);
  mocks.extras.mockResolvedValue(EXTRAS);
  mocks.articles.mockResolvedValue({ used: 1, cap: 4, remaining: 3, monthLabel: "December 2026" });
});

describe("Overview: the whole project at a glance", () => {
  it("opens with health, issues and what is waiting, in one sentence", async () => {
    expect(text(await render())).toContain("Health is 80 out of 100. 18 open issues on the site, and 14 items waiting for your review.");
  });

  it("shows each area's score with what holds it back, and flags an area with little current data", async () => {
    const page = text(await render());
    expect(page).toContain("Held back most by recent figures moving the wrong way.");
    expect(page).toContain("Limited data");
    expect(page).toContain("Held back most by data that is out of date.");
  });

  it("says in words whether each search figure got better or worse", async () => {
    const page = text(await render());
    expect(page).toContain("296 more than the previous 28 days");
    expect(page).toContain("2 fewer than the previous 28 days");
    expect(page).toContain("3.9 places higher than the previous 28 days");
  });

  it("gives every item that needs the person a button, and groups issues with a count", async () => {
    const html = await render();
    expect(html).toContain('href="/studio?status=pending_review"');
    expect(html).toContain('href="/studio/a-report"');
    expect(text(html)).toContain("November 2026 report");
    expect(text(html)).toContain("An AI discovery file is missing 15 places · AEO");
    expect(text(html)).toContain("Urgent: Google Search Console reports an error on the sitemap");
  });

  it("shows every watched page by area with what is open on it", async () => {
    const page = text(await render());
    expect(page).toContain("Everything being watched");
    expect(page).toContain("Sitemap monitoring 2 open issues");
    expect(page).toContain("Rank tracking No open issues Sample data");
    expect(page).toContain("Direct-answer optimization 3 drafts to review");
    expect(page).toContain("AI citation tracking First check 5 Jan 2999");
  });

  it("shows how the score is worked out, why an issue matters and how to fix it, and where each figure comes from", async () => {
    const page = text(await render());
    expect(page).toContain("50% open issues, 30% recent trends, 20% how current the data is");
    expect(page).toContain("Open issues 90 Recent trends 40 Current data 82");
    expect(page).toContain("Google found the sitemap but could not process part of it. How to fix it Open Sitemaps in Google Search Console");
    expect(page).toContain("Google Search Console, 28 days to 5 Dec 2026");
    expect(page).toContain("Google PageSpeed test, 6 Dec 2026");
  });

  it("every chart and headline figure is one link to its own section", async () => {
    const html = await render();
    const page = text(html);
    for (const href of ["/search-analytics", "/ga4-analytics", "/technical/core-web-vitals"]) expect(html, href).toMatch(new RegExp(`<a class="[^"]*overview-chart[^"]*" href="${href}"|<a href="${href}" class="[^"]*overview-chart`));
    expect(html).not.toContain("overview-tile-link");
    expect(html.match(/activity-tile-label">Times shown in Google/g)).toHaveLength(1);
    expect(page).toContain("5 Dec 2026: 7.1%");
    expect(page).toContain("Best 9.5, worst 14.2");
    // The health panel at the top is the only place the score appears, and checks are counted in "Work done for you".
    expect(html.match(/overview-chart"/g)).toHaveLength(6);
    expect(page).not.toMatch(/Health score, out of 100|Checks completed, by day/);
    expect(page).toContain("Visits to the site The line appears after the second reading.");
  });

  it("gives site speed a verdict in words and the article allowance a button", async () => {
    const html = await render();
    const page = text(html);
    expect(page).toContain("4.2 s Poor");
    expect(page).toContain("30 ms Good");
    expect(page).toContain("0.30 Poor");
    expect(page).toContain("1 of 4 requested in December 2026");
    expect(html).toContain('href="/studio/articles"');
  });

  it("never shows internal names", async () => {
    const page = text(await render());
    for (const banned of ["gsc_", "health_score", "psi_", "sitemap_gsc_error", "ai_discovery_file_missing", "sitemap-review", "Latest run", "succeeded", "$"]) expect(page, banned).not.toContain(banned);
  });

  it("a new brand with no score, no search data and no checks still reads as a page", async () => {
    mocks.overview.mockResolvedValue({ ...DATA, health: { overall: null, asOf: null, pillars: DATA.health.pillars.map((p) => ({ ...p, score: null, heldBackBy: null, limited: false })) }, search: null, impressionsSeries: [], pageSpeed: null, openIssues: 0, topIssues: [], latestReport: null });
    mocks.activity.mockResolvedValue({ ...ACTIVITY, hasAnyRun: false, runs: [], pendingDrafts: 0, pendingReports: 0, openIssues: 0 });
    mocks.extras.mockResolvedValue({ coverage: EXTRAS.coverage.map((c) => ({ ...c, items: [] })), vitals: { lcp: null, inp: null, cls: null }, charts: { clicks: [], position: [], clickRate: [], visits: [], phoneSpeed: [] } });
    const page = text(await render());
    expect(page).toContain("No open issues on the site.");
    expect(page).toContain("The first health score is worked out after the first month of checks.");
    expect(page).toContain("No data");
    expect(page).toContain("Nothing needs you right now.");
    expect(page).toContain("No checks have run yet.");
    expect(page).not.toContain("null");
    expect(page).not.toContain("NaN");
  });

  it("no accessible brand renders without querying", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(text(await render())).toContain("No brand available");
    expect(mocks.overview).not.toHaveBeenCalled();
  });
});

describe("Overview figures", () => {
  it("compares the latest 28 days with the 28 before, and refuses a shorter earlier period", () => {
    const full = points([...Array(28).fill(2), ...Array(28).fill(1)]);
    expect(periodFigure(full)).toEqual({ current: 56, previous: 28 });
    expect(periodFigure(full.slice(0, 40))).toEqual({ current: 56, previous: null });
    expect(periodFigure(full, true)).toEqual({ current: 2, previous: 1 });
    expect(periodFigure([])).toBeNull();
  });

  it("averages position by how often the site was shown, and ignores days it was not shown", () => {
    const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;
    const position = [{ period_date: day(3), value: "4" }, { period_date: day(2), value: "0" }, { period_date: day(1), value: "10" }];
    const impressions = [{ period_date: day(3), value: "30" }, { period_date: day(2), value: "0" }, { period_date: day(1), value: "10" }];
    expect(positionFigure(position, impressions)).toEqual({ current: 5.5, previous: null });
    expect(positionFigure([{ period_date: day(1), value: "0" }], impressions)).toBeNull();
  });

  it("reads only known numbers from the stored score breakdown", () => {
    const detail = [{ pillar: "GEO", findingsScore: 99.5, trendsScore: 100, freshnessScore: 21.8 }, { pillar: "AEO", findingsScore: 95, trendsScore: 100, freshnessScore: 90 }];
    expect(pillarFactors(detail, "GEO")).toEqual({ heldBackBy: "data that is out of date", limited: true, parts: { issues: 99.5, trends: 100, current: 21.8 } });
    expect(pillarFactors(detail, "AEO")).toEqual({ heldBackBy: null, limited: false, parts: { issues: 95, trends: 100, current: 90 } });
    expect(pillarFactors(detail, "SEO")).toEqual({ heldBackBy: null, limited: false, parts: null });
    expect(pillarFactors("not an array", "SEO")).toEqual({ heldBackBy: null, limited: false, parts: null });
  });
});
