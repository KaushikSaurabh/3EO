import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudioPage, { dynamic } from "@/app/studio/page";
import type { StudioSearchParams } from "@/lib/artifact-presentation";

// Round 015: /studio had zero dedicated test coverage before this round
// (only its detail route was exercised, indirectly, from other pages'
// test files) - this closes that real pre-existing gap, not just the
// new ArtifactRail wiring this round adds to it.
const mocks = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), statusBreakdown: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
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
});

describe("Studio list page", () => {
  it("is force-dynamic", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("requests an unscoped status breakdown (all kinds) when no kind filter is applied", async () => {
    await html(await StudioPage(props()));
    expect(mocks.statusBreakdown).toHaveBeenCalledWith({}, "pilot-tenant", {});
    const output = await html(await StudioPage(props()));
    expect(output).toContain("Drafts and reports");
  });

  it("scopes the rail to the selected kind, matching the list's own filter", async () => {
    const output = await html(await StudioPage(props({ kind: "blog_post_draft" })));
    expect(mocks.statusBreakdown).toHaveBeenCalledWith({}, "pilot-tenant", { kind: "blog_post_draft" });
    expect(output).toContain("Prepared so far");
  });

  it("shows the real status breakdown with recorded counts, not a fabricated figure", async () => {
    mocks.statusBreakdown.mockResolvedValue([{ status: "pending_review", count: 6 }, { status: "lint_failed", count: 4 }]);
    const output = await html(await StudioPage(props()));
    expect(output).toContain('class="drafting-rail-stat">10<');
    const rail = output.match(/<aside class="drafting-rail">([\s\S]*?)<\/aside>/)?.[1];
    expect(rail).toContain("Ready for your review");
    expect(rail).toContain("Did not pass checks");
    // "Approved" legitimately still appears elsewhere (the status filter
    // dropdown always offers all three options) - absent from the rail's
    // own breakdown specifically is the real claim worth checking.
    expect(rail).not.toContain("Approved");
  });

  it("lists real artifacts in the main column alongside the rail", async () => {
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

  it("propagates a status-breakdown query failure instead of a clean empty rail", async () => {
    mocks.statusBreakdown.mockRejectedValueOnce(new Error("status query failed"));
    await expect(html(await StudioPage(props()))).rejects.toThrow("status query failed");
  });
});
