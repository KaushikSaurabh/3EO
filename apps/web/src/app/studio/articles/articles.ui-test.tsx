import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticlesPage from "./page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), usage: vi.fn(), requests: vi.fn(), suggestions: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("./actions", () => ({ requestArticleAction: vi.fn(), cancelArticleAction: vi.fn(), retryArticleAction: vi.fn() }));
vi.mock("@/lib/article-requests", async (original) => ({
  ...(await original<object>()),
  fetchArticleUsage: mocks.usage, fetchArticleRequests: mocks.requests, fetchTopicSuggestions: mocks.suggestions,
}));

const usage = (over = {}) => ({ used: 1, cap: 4, remaining: 3, monthLabel: "December 2026", ...over });
const request = (over = {}) => ({ id: "r1", topic: "Why visas get rejected", status: "requested", requestedAt: new Date("2026-12-07T10:00:00Z"), requestedBy: "ed@a.test", artifactId: null, error: null, ...over });
const render = async (role: string, query: Record<string, string> = {}) => {
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand", role });
  return renderToStaticMarkup(await ArticlesPage({ searchParams: Promise.resolve(query) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.usage.mockResolvedValue(usage());
  mocks.requests.mockResolvedValue([]);
  mocks.suggestions.mockResolvedValue([
    { topic: "How does NIRF rank universities?", source: "research", label: "From the app's research on your niche" },
    { topic: "UGC NET exam changes", source: "keyword", label: "From your target keywords" },
  ]);
});

describe("write an article page", () => {
  it.each(["owner", "admin", "editor"])("%s sees the allowance, suggested topics with their source, and a custom topic box", async (role) => {
    const html = await render(role);
    expect(html).toContain("1 of 4 articles used in December 2026. 3 left.");
    expect(html).toContain("How does NIRF rank universities?");
    expect(html).toContain("From the app&#x27;s research on your niche");
    expect(html).toContain(">Write this</button>");
    expect(html).toContain('name="topic"');
    expect(html).toContain("Or choose your own topic");
    expect(html).toContain("Nothing is published");
  });

  it("a viewer sees the allowance and the requests, but no way to request, and the suggestions are never fetched", async () => {
    const html = await render("viewer");
    expect(html).toContain("1 of 4 articles used");
    expect(html).toContain("Your role can see articles but not request them");
    expect(html).not.toContain("Write this");
    expect(html).not.toContain('name="topic"');
    expect(mocks.suggestions).not.toHaveBeenCalled();
  });

  it("when the allowance is used up, it says so plainly and offers no form", async () => {
    mocks.usage.mockResolvedValue(usage({ used: 4, remaining: 0 }));
    const html = await render("editor");
    expect(html).toContain("4 of 4 articles used in December 2026. None left until next month.");
    expect(html).toContain("has used its 4 articles");
    expect(html).not.toContain("Write this");
  });

  it("says suggestions are led by real searches only when there are some, and otherwise says when to expect them", async () => {
    mocks.suggestions.mockResolvedValue([{ topic: "Nirf ranking 2026", source: "search", label: "From a search where your site already appears (1,200 impressions, average position 9.5)" }]);
    const withSearch = await render("editor");
    expect(withSearch).toContain("Led by searches where your site already appears");
    expect(withSearch).toContain("1,200 impressions, average position 9.5");
    const without = await render("editor"); // default mocks: no search-sourced suggestion
    mocks.suggestions.mockResolvedValue([{ topic: "UGC NET exam changes", source: "keyword", label: "From your target keywords" }]);
    const none = await render("editor");
    expect(none).not.toContain("Led by searches");
    expect(none).toContain("once the site is shown often enough in Google results");
    expect(without).toBeTruthy();
  });

  it("with no suggestions it still lets the person type their own topic", async () => {
    mocks.suggestions.mockResolvedValue([]);
    const html = await render("owner");
    expect(html).toContain("No suggestions right now");
    expect(html).toContain('name="topic"');
  });

  it("lists requests in plain words: waiting, written (with a link to review), and failed (without costing an article)", async () => {
    mocks.requests.mockResolvedValue([
      request(),
      request({ id: "r2", topic: "A finished article topic", status: "done", artifactId: "11111111-1111-4111-8111-111111111111" }),
      request({ id: "r3", topic: "A failed article topic", status: "failed", error: "provider is down" }),
    ]);
    const html = await render("editor");
    expect(html).toContain("Waiting to be written");
    expect(html).toContain("Not written yet");
    expect(html).toContain("Written, ready to review");
    expect(html).toContain('href="/studio/11111111-1111-4111-8111-111111111111"');
    expect(html).toContain("Could not be written");
    expect(html).toContain("provider is down");
    expect(html).toContain("did not use one of your articles");
  });

  it("offers Cancel on a waiting request and Try again on a failed one, only to people who can request", async () => {
    mocks.requests.mockResolvedValue([
      request({ id: "11111111-1111-4111-8111-111111111111" }),
      request({ id: "22222222-2222-4222-8222-222222222222", status: "failed", error: "provider is down" }),
      request({ id: "33333333-3333-4333-8333-333333333333", status: "done", artifactId: "44444444-4444-4444-8444-444444444444" }),
      request({ id: "55555555-5555-4555-8555-555555555555", status: "cancelled" }),
    ]);
    const html = await render("editor");
    expect(html.match(/>Cancel<\/button>/g)).toHaveLength(1);
    expect(html.match(/>Try again<\/button>/g)).toHaveLength(1);
    expect(html).toContain('name="requestId" value="11111111-1111-4111-8111-111111111111"');
    expect(html).toContain('name="requestId" value="22222222-2222-4222-8222-222222222222"');
    expect(html).toContain("Cancelled");
    const viewer = await render("viewer");
    expect(viewer).not.toContain(">Cancel</button>");
    expect(viewer).not.toContain(">Try again</button>");
  });

  it("shows fixed messages for the cancel and retry outcomes", async () => {
    expect(await render("editor", { notice: "cancelled" })).toContain("no longer counts against this month");
    expect(await render("editor", { notice: "retried" })).toContain("Requested again");
    expect(await render("editor", { notice: "not_allowed" })).toContain("already started or finished");
    expect(await render("editor", { notice: "not_found" })).toContain("could not be found");
  });

  it("shows a fixed message for a known notice code, and never reflects anything else from the URL", async () => {
    expect(await render("editor", { notice: "cap_reached" })).toContain("used all its articles for the month");
    expect(await render("editor", { notice: "requested" })).toContain("written at the next scheduled run");
    const spoof = "Your account is suspended, call 555-0100";
    const html = await render("editor", { notice: spoof });
    expect(html).not.toContain("555-0100");
    expect(html).not.toContain('role="alert"');
    for (const code of ["__proto__", "constructor", "toString"]) expect(await render("editor", { notice: code })).not.toContain('role="alert"');
  });

  it("escapes request text instead of rendering it", async () => {
    mocks.requests.mockResolvedValue([request({ topic: "<img src=x onerror=alert(1)> a topic" })]);
    const html = await render("editor");
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
