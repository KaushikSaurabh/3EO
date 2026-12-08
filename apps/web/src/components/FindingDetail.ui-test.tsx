import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FindingDetail } from "./FindingDetail";

const finding = {
  id: "00000000-0000-4000-8000-000000000001", task_id: "sitemap-review", run_id: "00000000-0000-4000-8000-0000000000aa",
  finding_type: "sitemap_gsc_error", severity: "error", entity_url: "https://example.test/sitemap.xml",
  detail: { message: "Google could not read 3 addresses.", errorCount: 3 },
  first_seen_at: new Date("2026-12-01T10:00:00Z"), last_seen_at: new Date("2026-12-07T10:00:00Z"), resolved_at: null,
};
const artifacts = [
  { id: "a1", kind: "schema_draft", status: "pending_review" as const, generated_at: new Date("2026-12-07T10:00:00Z"), approved_at: null },
  { id: "a2", kind: "schema_draft", status: "lint_failed" as const, generated_at: new Date("2026-12-07T10:00:00Z"), approved_at: null },
];
const render = (over: object = {}, drafts = artifacts) => renderToStaticMarkup(<FindingDetail tenantName="Brand One" finding={{ ...finding, ...over }} artifacts={drafts} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Issue page", () => {
  it("says what it is, why it matters, how to fix it and where", () => {
    const html = render();
    const page = text(html);
    expect(page).toContain("Google Search Console reports an error on the sitemap");
    expect(page).toContain("Google found the sitemap but could not process part of it.");
    expect(page).toContain("How to fix it Open Sitemaps in Google Search Console and read the error it lists.");
    expect(page).toContain("Status Open Urgent: fix this first");
    expect(page).toContain("First found 1 Dec 2026 By the Sitemap monitoring check");
    expect(page).toContain("Google could not read 3 addresses.");
    expect(page).toContain("Error Count 3");
    expect(html).toContain('href="https://example.test/sitemap.xml"');
  });

  it("offers a prepared draft with a button, and hides one that is not ready", () => {
    const html = render();
    expect(text(html)).toContain("Schema draft Ready for your review");
    expect(html).toContain('href="/studio/a1"');
    expect(html).not.toContain("/studio/a2");
    expect(text(render({}, []))).not.toContain("Prepared for you");
  });

  it("never shows internal names or identifiers", () => {
    const page = text(render());
    for (const banned of ["sitemap-review", "sitemap_gsc_error", finding.id, finding.run_id, "Run ID", "Task", "Lint", "tenant", "artifact"]) expect(page, banned).not.toContain(banned);
  });

  it("an unknown kind and a resolved idea still read as a page", () => {
    const page = text(render({ finding_type: "future_kind", severity: "info", entity_url: null, detail: {}, resolved_at: new Date("2026-12-08T00:00:00Z") }, []));
    expect(page).toContain("Future kind");
    expect(page).toContain("Status Resolved Resolved on 8 Dec 2026");
    expect(page).toContain("Where The whole site");
    expect(text(render({ sample: true, detail: { issue: "canonical_mismatch", cpc: 2 } }))).toContain("Sample data");
    expect(text(render({ detail: { issue: "canonical_mismatch", cpc: 2 } }))).toContain("Google chose a different main address than the page declares Cost per click in ads 2");
    expect(page).toContain("Nothing further was recorded.");
    expect(page).not.toContain("How to fix it");
  });
});
