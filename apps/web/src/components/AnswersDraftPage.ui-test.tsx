import { cloneElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SchemaPage, { dynamic as schemaDynamic } from "@/app/answers/schema-generation/page";
import AltTextPage, { dynamic as altDynamic } from "@/app/answers/alt-text-generation/page";
import DirectAnswerPage, { dynamic as directDynamic } from "@/app/answers/direct-answer-optimization/page";
import StudioArtifactPage from "@/app/studio/[id]/page";
import { AnswersAuditPage } from "@/components/AnswersAuditPage";

const mocks = vi.hoisted(() => ({ artifacts: vi.fn(), detail: vi.fn(), tenant: vi.fn(), findings: vi.fn(), severityBreakdown: vi.fn(), statusBreakdown: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/artifacts-data", () => ({ fetchArtifactsList: mocks.artifacts, fetchArtifactDetail: mocks.detail, fetchArtifactsStatusBreakdown: mocks.statusBreakdown }));
vi.mock("@/lib/findings-data", () => ({ fetchFindingsList: mocks.findings, fetchFindingsSeverityBreakdown: mocks.severityBreakdown }));

// Render the actual async server components with isolated test-only observations.
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function") {
    // Only manually invoke genuine async Server Components - renderToStaticMarkup
    // can't await them natively. A sync component (Sidebar uses real hooks:
    // useState/usePathname) must stay a real element so React's own render
    // pass provides them, not a bare function call outside any render.
    if (node.type.constructor.name !== "AsyncFunction") return node;
    const component = node.type as (props: unknown) => Promise<ReactNode>;
    return resolve(await component(node.props));
  }
  return node.props.children === undefined ? node : cloneElement(node, undefined, await resolve(node.props.children));
}
async function html(node: ReactNode) { return renderToStaticMarkup(await resolve(node)); }

const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.artifacts.mockResolvedValue({ items: [], total: 0 });
  mocks.findings.mockResolvedValue({ items: [], total: 0 });
  mocks.severityBreakdown.mockResolvedValue([]);
  mocks.statusBreakdown.mockResolvedValue([]);
});

describe("AEO draft workspaces and existing Studio review", () => {
  it("keeps all three artifact pages dynamic", () => {
    expect([schemaDynamic, altDynamic, directDynamic]).toEqual(Array(3).fill("force-dynamic"));
  });

  it.each([
    [SchemaPage, "schema_json", "No schema generation drafts recorded", "/answers/schema-validation"],
    [AltTextPage, "image_alt_text", "No alt-text generation drafts recorded", "/answers/image-alt-text"],
  ] as const)("renders an honest kind-scoped empty workspace with its audit link", async (page, kind, empty, audit) => {
    const output = await html(page());
    expect(mocks.artifacts).toHaveBeenCalledWith({}, "pilot-tenant", { kind }, 50, 0);
    expect(output).toContain(empty);
    expect(output).toContain("0 items");
    expect(output).toContain(`href="${audit}"`);
    expect(output).toContain(`href="/studio?kind=${kind}"`);
    expect(output).not.toContain(`href="/studio/${id}"`);
    expect(output).not.toContain("Approved");
  });

  it("includes lint-failed drafts and links the single text artifact to the existing Studio review", async () => {
    mocks.artifacts.mockResolvedValue({ total: 1, items: [{
      id, kind: "direct_answer_suggestions", status: "lint_failed",
      period_start: "2026-10-01", period_end: "2026-10-07",
      generated_at: new Date("2026-10-07T12:00:00Z"), approved_at: null,
    }] });
    const output = await html(DirectAnswerPage());
    expect(mocks.artifacts).toHaveBeenCalledWith({}, "pilot-tenant", { kind: "direct_answer_suggestions" }, 50, 0);
    expect(output).toContain("1 item");
    expect(output).toContain("Did not pass checks");
    expect(output).toContain(`href="/studio/${id}"`);
    expect(output).toContain('href="/studio?kind=direct_answer_suggestions"');
    expect(output).toContain('href="/answers/crawler-access"');
    expect(output).toContain('href="/answers/discovery-files"');
  });

  it("uses Studio's existing escaped text path and recorded review status, without a JSON content renderer", async () => {
    mocks.detail.mockResolvedValue({
      id, run_id: "test-run", kind: "direct_answer_suggestions", status: "lint_failed",
      content: "## Answer draft\n\nA recorded answer. <script>unsafe()</script>", storage_ref: "inline",
      attempt_count: 3, lint_output: "Test lint result", approved_at: null,
      generated_at: new Date("2026-10-07T12:00:00Z"), period_start: "2026-10-01", period_end: "2026-10-07",
    });
    const output = await html(await StudioArtifactPage({ params: Promise.resolve({ id }) }));
    expect(mocks.detail).toHaveBeenCalledWith({}, "pilot-tenant", id);
    expect(output).toContain('class="studio-draft">## Answer draft\n\nA recorded answer. &lt;script&gt;');
    expect(output).toContain("Did not pass checks");
    expect(output).toContain("Attempt count</dt><dd>3</dd>");
    expect(output).toContain("Content editing, regeneration and version comparisons are not available here.");
    expect(output).not.toContain("Recorded payload");
    expect(output).not.toContain("<script>");
  });

  it.each([
    ["schema", "/answers/schema-generation"],
    ["images", "/answers/alt-text-generation"],
    ["crawler", "/answers/direct-answer-optimization"],
    ["discovery", "/answers/direct-answer-optimization"],
  ] as const)("provides a named reciprocal draft link from the paired audit", async (module, destination) => {
    // Round 012: reciprocal draft links moved from AnswersAuditPage's own
    // navigation slot into the shared monitor-shape rail (MonitorRail),
    // which is generic across every workspace using this shape, not
    // AEO-specific - its aria-label reflects that real new scope.
    const output = await html(await AnswersAuditPage({ module, searchParams: Promise.resolve({}) }));
    expect(output).toContain('aria-label="Related destinations"');
    const paired = output.match(/<nav[^>]*aria-label="Related destinations"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
    expect(paired).toContain(`href="${destination}"`);
  });

  it("does not query artifacts when no tenant exists", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(await html(SchemaPage())).toContain("No brand available");
    expect(mocks.artifacts).not.toHaveBeenCalled();
  });

  it("does not disguise a query error as an empty workspace", async () => {
    mocks.artifacts.mockRejectedValueOnce(new Error("artifact query failed"));
    await expect(html(AltTextPage())).rejects.toThrow("artifact query failed");
  });
});
