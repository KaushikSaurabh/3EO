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
    expect(html).toContain("did not pass the writing check");
  });

  it("an approved artifact shows who approved it and no button", async () => {
    const html = await render("owner", { status: "approved", approved_at: new Date("2026-12-02T00:00:00Z"), approved_by_email: "boss@a.test" });
    expect(html).not.toContain(">Approve</button>");
    expect(html).toContain("boss@a.test");
  });

  it("older approvals with no recorded approver say so instead of inventing one", async () => {
    const html = await render("owner", { status: "approved", approved_at: new Date("2026-10-02T00:00:00Z"), approved_by_email: null });
    expect(html).toContain("Approved by</dt><dd>Not recorded</dd>");
  });

  it("shows the outcome of an approval attempt, and ignores unknown values", async () => {
    expect(await render("editor", {}, "not_pending")).toContain("can no longer be approved");
    // React 19 injects its own <script> for any form with a server action, so assert on the notice itself.
    const unknown = await render("editor", {}, "<script>");
    expect(unknown).not.toContain('role="alert"');
    expect(unknown).not.toContain('role="status"');
  });
});

describe("review aids on a written draft", () => {
  const draft = (text: string, lint: string | null = "0 high-severity tell(s).") => ({ kind: "blog_post_draft", content: text, lint_output: lint });

  it("tells the reviewer how many claims are marked [CHECK], with the right grammar", async () => {
    expect(await render("editor", draft("A claim [CHECK] and another [CHECK]."))).toContain("2 claims need checking.");
    expect(await render("editor", draft("One claim [CHECK] only."))).toContain("1 claim needs checking.");
    expect(await render("editor", draft("A clean draft."))).not.toContain("need checking");
  });

  it("shows the structure notes up front instead of burying them in the collapsed check", async () => {
    const lint = "0 high-severity tell(s).\n\nStructure notes for the reviewer (the draft does not fully meet the house structure):\n- Conclusion is 120 words.\n- H2 'X' does not end in a question mark.";
    const html = await render("editor", draft("Text.", lint));
    expect(html).toContain("Structure notes");
    expect(html).toContain("Conclusion is 120 words.");
    expect(html).toContain("does not end in a question mark");
    expect(await render("editor", draft("Text."))).not.toContain("Structure notes");
  });

  it("a structured report shows no check callout", async () => {
    expect(await render("editor", { kind: "monthly_report", storage_ref: '{"a":"[CHECK]"}', content: null })).not.toContain("need checking");
  });

  it("ignores prototype names in the approval query (no empty alert box)", async () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      const html = await render("editor", {}, name);
      expect(html).not.toContain('role="alert"');
      expect(html).not.toContain('role="status"');
    }
  });
});

describe("unknown artifact status", () => {
  it("a status the page does not know reads as in progress instead of crashing, and its stored name stays hidden", async () => {
    const html = await render("owner", { status: "archived" });
    expect(html).toContain("In progress");
    expect(html).not.toContain("archived");
  });
});
