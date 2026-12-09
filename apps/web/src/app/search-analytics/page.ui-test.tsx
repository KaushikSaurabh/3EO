import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchAnalyticsPage, { dynamic } from "./page";
import { byWeekday, summarise, topRows, type SearchDay } from "@/lib/search-analytics-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), latest: vi.fn(), data: vi.fn(), top: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/search-analytics-data", async (original) => ({ ...(await original<object>()), latestSearchDay: mocks.latest, fetchSearchAnalytics: mocks.data, fetchTopSearch: mocks.top }));

const day = (date: string, shown: number, clicks: number, position: number | null): SearchDay => ({ date, shown, clicks, position });
// Monday 30 Nov to Sunday 6 Dec 2026.
const DAYS = [day("2026-11-30", 10, 0, 12), day("2026-12-01", 40, 2, 8), day("2026-12-02", 20, 1, 9), day("2026-12-03", 0, 0, 0), day("2026-12-04", 30, 0, 20), day("2026-12-05", 0, 0, null), day("2026-12-06", 100, 1, 5)];
const BEFORE = [day("2026-11-23", 50, 1, 20), day("2026-11-24", 50, 1, 10)];
const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const render = async (query: Record<string, string> = {}) => renderToStaticMarkup(await SearchAnalyticsPage({ searchParams: Promise.resolve(query) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role: "viewer" });
  mocks.latest.mockResolvedValue("2026-12-06");
  mocks.top.mockResolvedValue(null);
  mocks.data.mockImplementation(async (_db, _tenant, period) => ({ period, previous: { start: "2026-11-23", end: "2026-11-29" }, days: DAYS, totals: summarise(DAYS), before: summarise(BEFORE), openIssues: 3 }));
});

describe("the figures", () => {
  it("add up views and clicks, and weight the position by how often the site was shown", () => {
    const totals = summarise(DAYS);
    expect(totals.shown).toBe(200);
    expect(totals.clicks).toBe(4);
    expect(totals.clickRate).toBeCloseTo(0.02);
    // (10*12 + 40*8 + 20*9 + 30*20 + 100*5) / 200. The two days the site was not shown are left out, not counted as 0.
    expect(totals.position).toBeCloseTo(8.6);
  });
  it("say nothing instead of zero when the site was never shown", () => {
    expect(summarise([day("2026-12-03", 0, 0, 0)])).toMatchObject({ clickRate: null, position: null });
    expect(summarise([])).toMatchObject({ shown: 0, clickRate: null, position: null, days: 0 });
  });
  it("average views for each day of the week, Monday first", () => {
    expect(byWeekday([...DAYS, day("2026-12-07", 30, 0, 9)]).map((w) => `${w.day} ${w.average}`)).toEqual(["Monday 20", "Tuesday 40", "Wednesday 20", "Thursday 0", "Friday 30", "Saturday 0", "Sunday 100"]);
  });
});

describe("Search analytics page", () => {
  it("opens on the 28 days ending with Google's newest figures, not today", async () => {
    expect(dynamic).toBe("force-dynamic");
    const html = await render();
    expect(mocks.data).toHaveBeenCalledWith({}, "t1", { start: "2026-11-09", end: "2026-12-06" });
    expect(html).toContain('<a aria-current="page" href="/search-analytics?from=2026-11-09&amp;to=2026-12-06">Last 28 days</a>');
    expect(flat(html)).toContain("Its newest figures are for 6 Dec 2026.");
  });

  it("shows each figure once, for the period, with its change and its chart", async () => {
    const page = flat(await render({ from: "2026-11-30", to: "2026-12-06" }));
    expect(mocks.data).toHaveBeenCalledWith({}, "t1", { start: "2026-11-30", end: "2026-12-06" });
    expect(page).toContain("from 30 Nov 2026 to 6 Dec 2026, compared with the 7 days before.");
    expect(page).toContain("Times shown in Google 200 in this period ▲ 100 more than the 7 days before");
    expect(page).toContain("Clicks from Google 4 in this period ▲ 2 more than the 7 days before");
    expect(page).toContain("Share of views that became clicks 2.0% in this period Same as the 7 days before");
    // Position 15.0 before, 8.6 now: a smaller number is a higher place, and the arrow points up.
    expect(page).toContain("Average position in Google 8.6 in this period ▲ 6.4 places higher than the 7 days before");
    expect(page).toContain("6 Dec 2026: 5.0");
    // A day the site was not shown has no position and no click rate, in the chart or the table.
    expect(page).not.toContain("3 Dec 2026: 0.0");
    expect(page).toContain("3 Dec 2026 0 0 Not shown Not shown");
  });

  it("draws out what the period shows", async () => {
    const page = flat(await render({ from: "2026-11-30", to: "2026-12-06" }));
    expect(page).toContain("Days on the first page of Google (average position 10 or better) 3 of 5");
    expect(page).toContain("Days with at least one click 3 of 7");
    expect(page).toContain("Most views in one day 100 on 6 Dec 2026");
    expect(page).toContain("Most clicks in one day 2 on 1 Dec 2026");
    expect(page).toContain("Open issues from the Google and sitemap checks 3");
    expect(page).toContain("Sunday 100");
  });

  it("says so plainly when Google has reported nothing, and compares with nothing", async () => {
    mocks.data.mockImplementation(async (_db, _tenant, period) => ({ period, previous: { start: "2026-11-23", end: "2026-11-29" }, days: [], totals: summarise([]), before: summarise([]), openIssues: 0 }));
    const page = flat(await render());
    expect(page).toContain("Google has not reported any search figures for this period.");
    expect(page).toContain("Nothing from the Google or sitemap checks is open.");
    expect(page).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("does not read anything without a brand", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await render()).toContain("No brand available");
    expect(mocks.data).not.toHaveBeenCalled();
  });
});

describe("searches and pages", () => {
  const stored = (name: string, kind: "query" | "page", value: number, clicks: number, position: number) => ({ value, dimensions: { [kind]: name, clicks, position, windowStart: "2026-11-09" } });

  it("reads stored rows most-shown first and drops any it cannot read", () => {
    const rows = topRows([stored("b", "query", 5, 0, 12), stored("a", "query", 25, 1, 7.48), { value: 9, dimensions: "not json" }, { value: 9, dimensions: { page: "wrong kind" } }, { value: "x", dimensions: { query: "bad value" } }, { value: 3, dimensions: JSON.stringify({ query: "c", clicks: 2, position: 0 }) }], "query");
    expect(rows).toEqual([{ name: "a", shown: 25, clicks: 1, position: 7.48 }, { name: "b", shown: 5, clicks: 0, position: 12 }, { name: "c", shown: 3, clicks: 2, position: null }]);
  });

  it("lists the first ten of each and folds the rest, with the window they cover", async () => {
    const queries = Array.from({ length: 12 }, (_, i) => ({ name: `search ${i + 1}`, shown: 100 - i, clicks: i === 0 ? 5 : 0, position: 5 + i }));
    mocks.top.mockResolvedValue({ window: { start: "2026-11-09", end: "2026-12-06" }, queries, pages: [{ name: "https://example.com/careers/report-2026", shown: 164, clicks: 2, position: 12.37 }] });
    const html = await render();
    // The snapshot asked for is the one ending on or before the period's last day.
    expect(mocks.top).toHaveBeenCalledWith({}, "t1", "2026-12-06");
    const page = flat(html);
    expect(page).toContain("The 28 days to 6 Dec 2026, up to 50 of each. Google names only some searches");
    expect(page).toContain("Top searches Search Times shown Clicks Click rate Average position search 1 100 5 5.0% 5.0");
    expect(page).toContain("Show the other 2");
    // A page is shown by its path and links to the real address in a new tab.
    expect(html).toMatch(/<a href="https:\/\/example\.com\/careers\/report-2026" target="_blank" rel="noopener noreferrer">\/careers\/report-2026/);
    expect(page).toContain("/careers/report-2026 (opens in a new tab) 164 2 1.2% 12.4");
  });

  it("says when they will appear before the first snapshot exists", async () => {
    const page = flat(await render());
    expect(page).toContain("are collected with the next daily check and appear here after it.");
    expect(page).not.toContain("Top searches");
  });

  it("only ever links a real web address", async () => {
    mocks.top.mockResolvedValue({ window: { start: "2026-11-09", end: "2026-12-06" }, queries: [], pages: [{ name: "javascript:alert(1)", shown: 3, clicks: 0, position: 4 }] });
    const html = await render();
    expect(html).not.toContain('href="javascript:');
    expect(flat(html)).toContain("Google named none for this window.");
  });
});
