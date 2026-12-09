import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchAnalyticsPage, { dynamic } from "./page";
import { byWeekday, summarise, type SearchDay } from "@/lib/search-analytics-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), latest: vi.fn(), data: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/search-analytics-data", async (original) => ({ ...(await original<object>()), latestSearchDay: mocks.latest, fetchSearchAnalytics: mocks.data }));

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
