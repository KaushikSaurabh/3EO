import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Ga4Page from "@/app/ga4-analytics/page";
import HealthPage from "@/app/composite-health/page";
import VitalsPage from "@/app/technical/core-web-vitals/page";
import BacklinksPage from "@/app/backlinks/page";
import { figureFrom } from "@/lib/figures-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), latest: vi.fn(), figures: vi.fn(), breakdown: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/figures-data", async (original) => ({ ...(await original<object>()), latestFigureDay: mocks.latest, fetchFigures: mocks.figures }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsStatusBreakdown: mocks.breakdown, fetchArtifactsList: mocks.list }));

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    if (node.type.constructor.name !== "AsyncFunction") return node;
    return resolve(await (node.type as (props: unknown) => Promise<ReactNode>)(node.props));
  }
  return node.props.children === undefined ? node : cloneElement(node, undefined, await resolve(node.props.children));
}
type AnyPage = (props: { searchParams: Promise<Record<string, string>> }) => ReactNode;
const render = async (Page: unknown, query: Record<string, string> = {}) => renderToStaticMarkup(await resolve((Page as AnyPage)({ searchParams: Promise.resolve(query) })));
const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const row = (metric_key: string, day: string, value: number, dimensions_hash = "none", dimensions: unknown = {}) => ({ metric_key, dimensions_hash, day, value, dimensions });
const PERIOD = { start: "2026-12-01", end: "2026-12-07" };
// The real calculation, fed with rows the test controls.
const answer = (rows: ReturnType<typeof row>[]) => mocks.figures.mockImplementation(async (_db, _tenant, period, specs: Parameters<typeof figureFrom>[0][]) => ({ previous: { start: "2026-11-24", end: "2026-11-30" }, figures: specs.map((spec) => figureFrom(spec, rows, period)) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role: "viewer" });
  mocks.latest.mockResolvedValue("2026-12-07");
  mocks.breakdown.mockResolvedValue([]);
  mocks.list.mockResolvedValue({ items: [], total: 0 });
  answer([]);
});

describe("one figure from its daily readings", () => {
  const rows = [row("ga4_sessions", "2026-11-28", 4), row("ga4_sessions", "2026-11-30", 6), row("ga4_sessions", "2026-12-02", 3), row("ga4_sessions", "2026-12-05", 5), row("other", "2026-12-05", 99)];

  it("adds up, averages or takes the newest, for the period and the one before", () => {
    expect(figureFrom({ key: "ga4_sessions", label: "", how: "sum" }, rows, PERIOD)).toMatchObject({ current: 8, previous: 10 });
    expect(figureFrom({ key: "ga4_sessions", label: "", how: "mean" }, rows, PERIOD)).toMatchObject({ current: 4, previous: 5 });
    expect(figureFrom({ key: "ga4_sessions", label: "", how: "latest" }, rows, PERIOD)).toMatchObject({ current: 5, previous: 6 });
    expect(figureFrom({ key: "ga4_sessions", label: "", how: "sum" }, rows, PERIOD).points).toEqual([{ date: "2026-12-02", value: 3 }, { date: "2026-12-05", value: 5 }]);
  });

  it("says nothing, not zero, when there are no readings", () => {
    expect(figureFrom({ key: "missing", label: "", how: "sum" }, rows, PERIOD)).toEqual({ points: [], current: null, previous: null });
  });

  it("keeps phones and desktop apart, and reads a number recorded alongside the reading", () => {
    const mixed = [row("psi_lcp", "2026-12-02", 5000, "mobile_lab"), row("psi_lcp", "2026-12-02", 1200, "desktop_lab"), row("backlinks_summary", "2026-12-03", 280000, "none", JSON.stringify({ referringDomains: 4000, rank: "n/a" }))];
    expect(figureFrom({ key: "psi_lcp", series: "mobile_lab", label: "", how: "mean" }, mixed, PERIOD).current).toBe(5000);
    expect(figureFrom({ key: "psi_lcp", series: "desktop_lab", label: "", how: "mean" }, mixed, PERIOD).current).toBe(1200);
    expect(figureFrom({ key: "backlinks_summary", field: "referringDomains", label: "", how: "latest" }, mixed, PERIOD).current).toBe(4000);
    // A field that is not a number is no reading at all.
    expect(figureFrom({ key: "backlinks_summary", field: "rank", label: "", how: "latest" }, mixed, PERIOD).current).toBeNull();
  });

  it("turns a stored share into a percentage", () => {
    expect(figureFrom({ key: "r", label: "", how: "mean", scale: 100 }, [row("r", "2026-12-02", 0.5), row("r", "2026-12-03", 1)], PERIOD).current).toBe(75);
  });
});

describe("figures pages", () => {
  it("open on the 28 days ending with the newest reading, and offer other periods", async () => {
    const html = await render(Ga4Page);
    expect(mocks.figures).toHaveBeenCalledWith({}, "t1", { start: "2026-11-10", end: "2026-12-07" }, expect.any(Array));
    expect(html).toContain('<a aria-current="page" href="/ga4-analytics?from=2026-11-10&amp;to=2026-12-07">Last 28 days</a>');
    expect(html).toContain("<h1>Website visits</h1>");
    await render(Ga4Page, { from: "2026-12-01", to: "2026-12-07" });
    expect(mocks.figures).toHaveBeenLastCalledWith({}, "t1", PERIOD, expect.any(Array));
  });

  it("Website visits: each figure for the period, with its change in words", async () => {
    answer([row("ga4_sessions", "2026-11-28", 2), row("ga4_sessions", "2026-12-02", 3), row("ga4_sessions", "2026-12-05", 5), row("ga4_engagement_rate", "2026-12-02", 0.5), row("ga4_engagement_rate", "2026-11-28", 0.75)]);
    const page = flat(await render(Ga4Page, { from: "2026-12-01", to: "2026-12-07" }));
    expect(page).toContain("Visits to the site 8 in this period ▲ 6 more than the 7 days before");
    expect(page).toContain("Visits where the person engaged 50% average ▼ 25 points lower than the 7 days before");
    expect(page).toContain("Goals completed No readings in this period.");
    expect(page).toContain("Show all 2 days");
    expect(page).toContain("5 Dec 2026 5 No reading No reading No reading");
    expect(page).not.toMatch(/NaN|undefined|ga4_/);
  });

  it("Core Web Vitals: phones and desktop apart, with Google's verdicts and faster or slower in words", async () => {
    answer([
      row("psi_lcp", "2026-12-02", 5800, "mobile_lab"), row("psi_lcp", "2026-11-28", 6000, "mobile_lab"), row("psi_lcp", "2026-12-02", 1300, "desktop_lab"),
      row("psi_performance_score", "2026-12-02", 74, "mobile_lab"), row("psi_performance_score", "2026-12-02", 95, "desktop_lab"),
      row("psi_inp", "2026-12-02", 63, "mobile_lab"), row("psi_cls", "2026-12-02", 0.3, "mobile_lab"),
    ]);
    mocks.breakdown.mockResolvedValue([{ status: "pending_review", count: 2 }]);
    const html = await render(VitalsPage, { from: "2026-12-01", to: "2026-12-07" });
    const page = flat(html);
    const phones = page.slice(page.indexOf("On phones"), page.indexOf("On desktop")), desktop = page.slice(page.indexOf("On desktop"));
    expect(phones).toContain("Main content appears in 5.8 s average · Poor ▲ 200 ms faster than the 7 days before");
    expect(phones).toContain("Speed score, out of 100 74 average · Needs work");
    expect(phones).toContain("Responds to a tap in 63 ms average · Good");
    expect(phones).toContain("Layout shift while loading 0.30 average · Poor");
    expect(desktop).toContain("Main content appears in 1.3 s average · Good");
    expect(desktop).toContain("Speed score, out of 100 95 average · Good");
    expect(page).toContain("Recommendations to make the site faster 2 ready for your review Review them");
    expect(html).toContain('href="/studio?kind=page_speed_recommendations"');
    expect(page).not.toMatch(/mobile_lab|desktop_lab|psi_/);
  });

  it("Health score: the four scores and how they are worked out", async () => {
    answer([row("health_score_overall", "2026-11-30", 80), row("health_score_overall", "2026-12-06", 85), row("health_score_geo", "2026-12-06", 45)]);
    const page = flat(await render(HealthPage, { from: "2026-12-01", to: "2026-12-07" }));
    expect(page).toContain("Overall health, out of 100 85 latest reading · Good ▲ 5 points higher than the 7 days before");
    expect(page).toContain("AI presence (GEO), out of 100 45 latest reading · Poor No earlier period to compare yet");
    expect(page).toContain("How each score is worked out");
    expect(page).toContain("50%");
  });

  it("Backlinks: labelled as sample data, with the lists folded", async () => {
    answer([row("backlinks_summary", "2026-11-27", 290289, "none", { referringDomains: 3501, rank: 55, backlinksSpamScore: 16 }), row("backlinks_summary", "2026-12-04", 280743, "none", { referringDomains: 4000, rank: 60, backlinksSpamScore: 16 })]);
    mocks.list.mockResolvedValue({ total: 1, items: [{ id: "00000000-0000-4000-8000-000000000001", kind: "backlink_list", status: "pending_review", period_start: "2026-12-04", period_end: "2026-12-04", generated_at: new Date("2026-12-04T10:00:00Z"), approved_at: null }] });
    const html = await render(BacklinksPage, { from: "2026-12-01", to: "2026-12-07" });
    const page = flat(html);
    expect(page).toContain("Backlinks Sample data");
    expect(page).toContain("These figures are sample data, not real measurements, so do not act on them.");
    expect(page).toContain("Links from other sites 280,743 latest reading ▼ 9,546 fewer than the 7 days before");
    expect(page).toContain("Sites that link here 4,000 latest reading ▲ 499 more than the 7 days before");
    expect(page).toContain("Spam score of the links 16 latest reading Same as the 7 days before");
    expect(mocks.list).toHaveBeenCalledWith({}, "t1", { kind: "backlink_list" }, 50, 0);
    expect(page).toContain("Show all 1 lists");
    // A list of figures is for reference; it is never offered for approval.
    expect(page).toContain("For reference");
    expect(page).not.toMatch(/backlinks_summary|referringDomains|backlink_list/);
  });

  it("says plainly when there are no readings at all", async () => {
    mocks.latest.mockResolvedValue(null);
    const page = flat(await render(Ga4Page));
    expect(page).toContain("No readings in this period.");
    expect(page).not.toMatch(/NaN|undefined|Invalid/);
  });

  it("no brand: says so and reads nothing", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await render(VitalsPage)).toContain("No brand available");
    for (const fn of [mocks.latest, mocks.figures, mocks.breakdown]) expect(fn).not.toHaveBeenCalled();
  });

  it("propagates a failed read", async () => {
    mocks.figures.mockRejectedValueOnce(new Error("figures failed"));
    await expect(render(Ga4Page)).rejects.toThrow("figures failed");
  });
});
