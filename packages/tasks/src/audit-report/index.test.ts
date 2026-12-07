import { describe, it, expect } from "vitest";
import { AUDIT_TASK_SLUGS, auditReportTask, composeAuditReport, tierOf } from "./index.js";

const PERIOD = ["2026-11-01", "2026-11-30"] as const;
const f = (over: Partial<Parameters<typeof composeAuditReport>[0][number]> = {}) => ({
  id: "x", task_id: "sitemap-review", finding_type: "sitemap_fetch_error", severity: "error", entity_url: "https://s.test/sitemap.xml",
  detail: { error: "HTTP 404 Not Found" }, first_seen_at: "2026-11-10T10:00:00Z", last_seen_at: "2026-11-10T10:00:00Z", resolved_at: null, ...over,
});

describe("severity tiers use the vocabulary the checks actually record", () => {
  it.each([
    ["critical", "attention"], ["error", "attention"], ["high", "attention"],
    ["warning", "worth"], ["medium", "worth"],
    ["info", "info"], ["low", "info"], ["something-new", "info"], ["ERROR", "attention"],
  ])("%s -> %s", (severity, tier) => expect(tierOf(severity)).toBe(tier));
});

describe("composeAuditReport", () => {
  it("collapses legacy one-row-per-day duplicates into ONE issue (the old report counted 174 for 2 problems)", () => {
    const rows = Array.from({ length: 92 }, (_, i) => f({ first_seen_at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T08:00:00Z`, last_seen_at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T08:00:00Z` }));
    const r = composeAuditReport(rows, ...PERIOD);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ occurrences: 92, firstSeen: "2026-11-01", lastSeen: "2026-11-28", status: "open", tier: "attention" });
    expect(r.summary).toMatchObject({ openIssues: 1, resolvedIssues: 0, openByTier: { attention: 1, worth: 0, info: 0 } });
  });

  it("keeps different pages and different problem types as separate issues", () => {
    const r = composeAuditReport([
      f(), f({ finding_type: "sitemap_not_submitted", severity: "warning" }),
      f({ task_id: "ai-discovery-files-audit", finding_type: "ai_discovery_file_missing", severity: "warning", entity_url: "https://s.test/llms.txt" }),
      f({ task_id: "ai-discovery-files-audit", finding_type: "ai_discovery_file_missing", severity: "warning", entity_url: "https://s.test/ai/service.json" }),
    ], ...PERIOD);
    expect(r.issues).toHaveLength(4);
    expect(r.summary.openByTask).toEqual([{ taskId: "ai-discovery-files-audit", label: "AI discovery files", open: 2 }, { taskId: "sitemap-review", label: "Sitemap", open: 2 }]);
  });

  it("describes each issue in plain language with why it matters and what to do", () => {
    const [issue] = composeAuditReport([f()], ...PERIOD).issues;
    expect(issue!.title).toBe("The sitemap cannot be fetched");
    expect(issue!.why).toMatch(/crawlers/);
    expect(issue!.fix).toMatch(/Brand settings/);
    expect(issue!.note).toBe("HTTP 404 Not Found");
    expect(issue!.taskLabel).toBe("Sitemap");
  });

  it("never invents advice for a finding type it has no description for", () => {
    const [issue] = composeAuditReport([f({ finding_type: "brand_new_check_failed", task_id: "some-new-task" })], ...PERIOD).issues;
    expect(issue).toMatchObject({ title: "Brand new check failed", why: null, fix: null, taskLabel: "Some new task" });
  });

  it("is resolved only when every recorded occurrence is resolved, and reports the worst severity seen", () => {
    const all = composeAuditReport([f({ resolved_at: "2026-11-12T00:00:00Z", severity: "warning" }), f({ resolved_at: "2026-11-13T00:00:00Z" })], ...PERIOD);
    expect(all.issues[0]).toMatchObject({ status: "resolved", severity: "error" });
    expect(all.summary).toMatchObject({ openIssues: 0, resolvedIssues: 1 });
    const some = composeAuditReport([f({ resolved_at: "2026-11-12T00:00:00Z" }), f()], ...PERIOD);
    expect(some.issues[0]!.status).toBe("open");
  });

  it("marks issues first seen inside the period as new", () => {
    const r = composeAuditReport([f({ first_seen_at: "2026-10-03T00:00:00Z", last_seen_at: "2026-11-20T00:00:00Z" }), f({ finding_type: "indexing_issue", task_id: "gsc-technical-health", entity_url: null, first_seen_at: "2026-11-15T00:00:00Z" })], ...PERIOD);
    expect(Object.fromEntries(r.issues.map((i) => [i.findingType, i.newInPeriod]))).toEqual({ sitemap_fetch_error: false, indexing_issue: true });
    expect(r.summary.newInPeriod).toBe(1);
  });

  it("lists open issues first, most serious tier first, and reads detail given as a JSON string", () => {
    const r = composeAuditReport([
      f({ finding_type: "a_info", severity: "info", entity_url: "1" }),
      f({ finding_type: "b_err", severity: "error", entity_url: "2", detail: JSON.stringify({ message: "boom" }) }),
      f({ finding_type: "c_done", severity: "error", entity_url: "3", resolved_at: "2026-11-02T00:00:00Z" }),
      f({ finding_type: "d_warn", severity: "warning", entity_url: "4" }),
    ], ...PERIOD);
    expect(r.issues.map((i) => i.findingType)).toEqual(["b_err", "d_warn", "a_info", "c_done"]);
    expect(r.issues[0]!.note).toBe("boom");
  });

  it("handles no findings", () => {
    const r = composeAuditReport([], ...PERIOD);
    expect(r.issues).toEqual([]);
    expect(r.summary).toMatchObject({ openIssues: 0, resolvedIssues: 0, newInPeriod: 0 });
    expect(r.version).toBe(2);
  });
});

describe("auditReportTask step structure & target task slugs", () => {
  it("has taskId 'audit-report' and compose_and_write step", () => {
    expect(auditReportTask.taskId).toBe("audit-report");
    expect(auditReportTask.steps).toHaveLength(1);
    expect(auditReportTask.steps[0]?.name).toBe("compose_and_write");
  });

  it("covers every audit check, including the ones the old report left out", () => {
    expect([...AUDIT_TASK_SLUGS].sort()).toEqual([
      "ai-crawler-audit", "ai-discovery-files-audit", "backlink-audit", "gsc-technical-health",
      "image-alt-audit", "internal-linking-audit", "schema-validation", "sitemap-review",
    ]);
  });
});
