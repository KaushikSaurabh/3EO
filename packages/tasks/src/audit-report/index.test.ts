import { describe, it, expect } from "vitest";
import { composeAuditReport, auditReportTask, AUDIT_TASK_SLUGS } from "./index.js";

describe("auditReportTask pure composition logic", () => {
  it("groups findings by severity and first_seen_at date correctly", () => {
    const rawRows = [
      {
        id: "f-1",
        task_id: "sitemap-review",
        finding_type: "broken_link",
        severity: "CRITICAL",
        entity_url: "https://example.com/dead",
        detail: { httpCode: 404 },
        first_seen_at: "2026-08-10T10:00:00Z",
        last_seen_at: "2026-08-15T10:00:00Z",
        resolved_at: null,
      },
      {
        id: "f-2",
        task_id: "schema-validation",
        finding_type: "missing_schema",
        severity: "HIGH",
        entity_url: "https://example.com/product/1",
        detail: { missingField: "price" },
        first_seen_at: "2026-08-10T11:00:00Z",
        last_seen_at: "2026-08-15T10:00:00Z",
        resolved_at: "2026-08-12T12:00:00Z",
      },
      {
        id: "f-3",
        task_id: "gsc-technical-health",
        finding_type: "indexing_error",
        severity: "CRITICAL",
        entity_url: "https://example.com/noindex",
        detail: {},
        first_seen_at: "2026-08-14T09:00:00Z",
        last_seen_at: "2026-08-15T10:00:00Z",
        resolved_at: null,
      },
    ];

    const report = composeAuditReport(rawRows, "2026-08-01", "2026-08-31");

    expect(report.period).toEqual({ start: "2026-08-01", end: "2026-08-31" });
    expect(report.summary.totalFindingsCount).toBe(3);
    expect(report.summary.unresolvedFindingsCount).toBe(2);

    expect(report.summary.countsBySeverity.critical).toBe(2);
    expect(report.summary.countsBySeverity.high).toBe(1);

    expect(report.summary.countsByTask["sitemap-review"]).toBe(1);
    expect(report.summary.countsByTask["schema-validation"]).toBe(1);
    expect(report.summary.countsByTask["gsc-technical-health"]).toBe(1);

    expect(report.findingsBySeverity.critical).toHaveLength(2);
    expect(report.findingsBySeverity.high).toHaveLength(1);

    expect(report.findingsGroupedByFirstSeen).toHaveLength(2);
    expect(report.findingsGroupedByFirstSeen[0]?.firstSeenDate).toBe("2026-08-14");
    expect(report.findingsGroupedByFirstSeen[0]?.count).toBe(1);
    expect(report.findingsGroupedByFirstSeen[1]?.firstSeenDate).toBe("2026-08-10");
    expect(report.findingsGroupedByFirstSeen[1]?.count).toBe(2);
  });

  it("handles empty findings gracefully", () => {
    const report = composeAuditReport([], "2026-08-01", "2026-08-31");
    expect(report.summary.totalFindingsCount).toBe(0);
    expect(report.summary.unresolvedFindingsCount).toBe(0);
    expect(report.findingsGroupedByFirstSeen).toHaveLength(0);
  });
});

describe("auditReportTask step structure & target task slugs", () => {
  it("has taskId 'audit-report' and compose_and_write step", () => {
    expect(auditReportTask.taskId).toBe("audit-report");
    expect(auditReportTask.steps).toHaveLength(1);
    expect(auditReportTask.steps[0]?.name).toBe("compose_and_write");
  });

  it("targets the 4 specified monitor & audit task slugs", () => {
    expect(AUDIT_TASK_SLUGS).toEqual([
      "ai-crawler-audit",
      "gsc-technical-health",
      "schema-validation",
      "sitemap-review",
    ]);
  });
});
