import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudioPage, { dynamic } from "@/app/studio/page";
import type { StudioSearchParams } from "@/lib/artifact-presentation";

// Round 015: /studio had zero dedicated test coverage before this round
// (only its detail route was exercised, indirectly, from other pages'
// test files) - this closes that real pre-existing gap, not just the
// new ArtifactRail wiring this round adds to it.
const mocks = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), statusBreakdown: vi.fn(), articles: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/article-requests", () => ({ fetchArticleUsage: mocks.articles }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.list, fetchArtifactsStatusBreakdown: mocks.statusBreakdown }));

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    if (node.type.constructor.name !== "AsyncFunction") return node;
    const component = node.type as (props: unknown) => Promise<ReactNode>;
    return resolve(await component(node.props));
  }
  return node.props.children === undefined ? node : cloneElement(node, undefined, await resolve(node.props.children));
}
async function html(node: ReactNode) { return renderToStaticMarkup(await resolve(node)); }
function props(query: StudioSearchParams = {}) { return { searchParams: Promise.resolve(query) }; }

const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.list.mockResolvedValue({ items: [], total: 0 });
  mocks.statusBreakdown.mockResolvedValue([]);
  mocks.articles.mockResolvedValue({ used: 2, cap: 4, remaining: 2, monthLabel: "December 2026" });
});

describe("Studio list page", () => {
  it("is force-dynamic", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("leads with the numbers: one tile per status, each a link to that part of the list", async () => {
    mocks.statusBreakdown.mockResolvedValue([{ status: "pending_review", count: 6 }, { status: "lint_failed", count: 4 }, { status: "reference", count: 11 }]);
    const output = await html(await StudioPage(props({ kind: "blog_post_draft" })));
    // The tiles count the whole studio, whatever filter the list below carries.
    expect(mocks.statusBreakdown).toHaveBeenCalledWith({}, "pilot-tenant", {});
    for (const [label, n, status] of [["Ready for your review", 6, "pending_review"], ["Approved", 0, "approved"], ["Did not pass checks", 4, "lint_failed"], ["For reference", 11, "reference"]] as const) {
      expect(output).toMatch(new RegExp(`href="/studio[?]status=${status}#all"[^>]*><div class="activity-tile-label">${label}</div><div class="activity-tile-value">${n}<`));
    }
    expect(output).toContain("6 items are ready for your review.");
  });

  it("groups what is waiting by type and offers the newest of each to open", async () => {
    const item = (n: number, kind: string, day: string) => ({ id: id.replace(/1$/, String(n)), kind, status: "pending_review", period_start: day, period_end: day, generated_at: new Date(`${day}T12:00:00Z`), approved_at: null });
    mocks.list.mockImplementation(async (_db, _tenant, filters) => filters.status === "pending_review" && !filters.kind
      ? { items: [item(3, "monthly_report", "2026-12-07"), item(2, "monthly_report", "2026-11-07"), item(4, "blog_post_draft", "2026-12-01")], total: 3 }
      : { items: [], total: 0 });
    const output = await html(await StudioPage(props()));
    const panel = output.match(/<h2>Review next<\/h2>([\s\S]*?)<\/section>/)?.[1] ?? "";
    expect(panel).toContain("Monthly report");
    expect(panel).toContain("2 ready · newest prepared 7 Dec 2026");
    expect(panel).toContain('href="/studio?kind=monthly_report&amp;status=pending_review#all"');
    expect(panel).toContain(`href="/studio/${id.replace(/1$/, "3")}"`);
    expect(panel).toContain("Open the newest");
    expect(panel).toContain("Open it");
    // No internal names reach the page.
    expect(output).not.toMatch(/>monthly_report<|>blog_post_draft</);
  });

  it("says so when nothing is waiting, and keeps the full list folded until a filter is used", async () => {
    const quiet = await html(await StudioPage(props()));
    expect(quiet).toContain("Nothing is waiting for your review.");
    expect(quiet).toContain('<details class="queue-list"><summary>Show the full list</summary>');
    expect(await html(await StudioPage(props({ status: "approved" })))).toContain('<details class="queue-list" open="">');
    expect(quiet).toContain("2 of 4");
  });

  it("lists the items in the full list", async () => {
    mocks.list.mockResolvedValue({ items: [{
      id, kind: "blog_post_draft", status: "pending_review", period_start: "2026-10-01", period_end: "2026-10-07",
      generated_at: new Date("2026-10-07T12:00:00Z"), approved_at: null,
    }], total: 1 });
    const output = await html(await StudioPage(props()));
    expect(output).toContain(`href="/studio/${id}"`);
    expect(output).toContain("1 item");
  });

  it("does not query without a tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(await StudioPage(props()))).toContain("No brand available");
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.statusBreakdown).not.toHaveBeenCalled();
  });

  it("propagates a status-breakdown query failure instead of showing zeros", async () => {
    mocks.statusBreakdown.mockRejectedValueOnce(new Error("status query failed"));
    await expect(StudioPage(props())).rejects.toThrow("status query failed");
  });
});
