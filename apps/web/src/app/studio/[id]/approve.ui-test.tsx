import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StudioArtifactPage from "./page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), detail: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactDetail: mocks.detail }));
vi.mock("./actions", () => ({ approveArtifactAction: vi.fn() }));
vi.mock("@/components/ArtifactContent", () => ({ ArtifactContent: () => null }));

const ID = "11111111-1111-4111-8111-111111111111";
const artifact = (over: object = {}) => ({
  id: ID, run_id: "r", kind: "monthly_report", content: "x", storage_ref: "inline", status: "pending_review", attempt_count: 1, lint_output: null,
  period_start: "2026-11-01", period_end: "2026-11-30", generated_at: new Date("2026-12-01T00:00:00Z"), approved_at: null, approved_by_email: null, ...over,
});
const render = async (role: string, over: object = {}, approval?: string) => {
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand", role });
  mocks.detail.mockResolvedValue(artifact(over));
  return renderToStaticMarkup(await StudioArtifactPage({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve(approval ? { approval } : {}) }));
};

beforeEach(() => vi.clearAllMocks());

describe("studio approve button", () => {
  it.each(["owner", "admin", "editor"])("%s sees Approve on a pending artifact", async (role) => {
    expect(await render(role)).toContain(">Approve</button>");
  });

  it("viewer does not get a button and is told why", async () => {
    const html = await render("viewer");
    expect(html).not.toContain(">Approve</button>");
    expect(html).toContain("not approve it");
  });

  it("a lint-failed draft offers no button for anyone", async () => {
    const html = await render("owner", { status: "lint_failed" });
    expect(html).not.toContain(">Approve</button>");
    expect(html).toContain("failed the lint check");
  });

  it("an approved artifact shows who approved it and no button", async () => {
    const html = await render("owner", { status: "approved", approved_at: new Date("2026-12-02T00:00:00Z"), approved_by_email: "boss@a.test" });
    expect(html).not.toContain(">Approve</button>");
    expect(html).toContain("boss@a.test");
  });

  it("older approvals with no recorded approver say so instead of inventing one", async () => {
    const html = await render("owner", { status: "approved", approved_at: new Date("2026-10-02T00:00:00Z"), approved_by_email: null });
    expect(html).toContain("approved before sign-in existed");
  });

  it("shows the outcome of an approval attempt, and ignores unknown values", async () => {
    expect(await render("editor", {}, "not_pending")).toContain("can no longer be approved");
    // React 19 injects its own <script> for any form with a server action, so assert on the notice itself.
    const unknown = await render("editor", {}, "<script>");
    expect(unknown).not.toContain('role="alert"');
    expect(unknown).not.toContain('role="status"');
  });
});
