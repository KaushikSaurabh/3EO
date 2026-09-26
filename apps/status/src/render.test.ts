import { describe, it, expect } from "vitest";
import { renderStatusHtml } from "./render.js";
import type { StatusData } from "./data.js";

describe("renderStatusHtml", () => {
  const getEmptyData = (): StatusData => ({
    tenants: [],
    selectedTenantId: null,
    runs: [],
    steps: [],
    findings: [],
    metrics: [],
    artifacts: [],
  });

  it("escapes HTML in tenant name, finding detail, and error strings", () => {
    const maliciousString = '<script>alert("xss & \'hack\'")</script>';
    const escapedString = '&lt;script&gt;alert(&quot;xss &amp; &#039;hack&#039;&quot;)&lt;/script&gt;';

    const data: StatusData = {
      ...getEmptyData(),
      tenants: [{ id: "1", name: maliciousString }],
      steps: [{
        id: "step1", run_id: "run1", tenant_id: "1", tenant_name: "tenant", task_id: "task", step_name: "step",
        status: "failed", attempts: 1, last_error: maliciousString, created_at: new Date("2026-01-01T00:00:00Z")
      }],
      findings: [{
        id: "finding1", tenant_id: "1", tenant_name: "tenant", task_id: "task", run_id: "run1",
        finding_type: "type", severity: "high", entity_url: null, detail: { malicious: maliciousString },
        first_seen_at: new Date("2026-01-01T00:00:00Z"), last_seen_at: new Date("2026-01-01T00:00:00Z"), resolved_at: null
      }]
    };

    const html = renderStatusHtml(data);
    expect(html).toContain(escapedString);
    expect(html).not.toContain(maliciousString);
  });

  it("renders empty states when arrays are empty", () => {
    const data = getEmptyData();
    const html = renderStatusHtml(data);

    expect(html).toContain("No runs recorded");
    expect(html).toContain("No job run steps recorded");
    expect(html).toContain("No findings recorded");
    expect(html).toContain("No metrics recorded");
    expect(html).toContain("No artifacts recorded");
  });

  it("renders populated tables correctly", () => {
    const data: StatusData = {
      ...getEmptyData(),
      runs: [{
        id: "run-123", tenant_id: "t1", tenant_name: "T1", cadence: "daily", trigger_source: "cron",
        status: "succeeded", started_at: new Date("2026-01-01T00:00:00Z"), finished_at: new Date("2026-01-01T01:00:00Z")
      }],
      steps: [{
        id: "step-123", run_id: "run-123", tenant_id: "t1", tenant_name: "T1", task_id: "task1", step_name: "step1",
        status: "succeeded", attempts: 1, last_error: null, created_at: new Date("2026-01-01T00:00:00Z")
      }],
      findings: [{
        id: "finding-123", tenant_id: "t1", tenant_name: "T1", task_id: "task1", run_id: "run-123",
        finding_type: "error", severity: "high", entity_url: "http://test.com", detail: { foo: "bar" },
        first_seen_at: new Date("2026-01-01T00:00:00Z"), last_seen_at: new Date("2026-01-01T00:00:00Z"), resolved_at: null
      }],
      metrics: [{
        id: "metric-123", tenant_id: "t1", tenant_name: "T1", task_id: "task1", run_id: "run-123",
        metric_key: "clicks", dimensions: { device: "desktop" }, value: 100, period_date: "2026-01-01",
        observed_at: new Date("2026-01-01T00:00:00Z")
      }],
      artifacts: [{
        id: "artifact-123", tenant_id: "t1", tenant_name: "T1", run_id: "run-123",
        kind: "report", period_start: "2026-01-01", period_end: "2026-01-31",
        storage_ref: "ref1", generated_at: new Date("2026-01-01T00:00:00Z"), content: "report content",
        status: "pending_review", attempt_count: 1, lint_output: null, approved_at: null
      }]
    };

    const html = renderStatusHtml(data);

    // Check runs table
    expect(html).toContain("run-123");
    expect(html).toContain("succeeded");

    // Check steps table
    expect(html).toContain("step-123");
    expect(html).toContain("step1");

    // Check findings table
    expect(html).toContain("finding-123");
    expect(html).toContain("http://test.com");
    expect(html).toContain("{&quot;foo&quot;:&quot;bar&quot;}"); // JSON escaping of quotes

    // Check metrics table
    expect(html).toContain("metric-123");
    expect(html).toContain("desktop");

    // Check artifacts table
    expect(html).toContain("artifact-123");
    expect(html).toContain("report content");
    expect(html).toContain("pending_review");
  });

  it("renders tenant-nav switcher and summary-strip", () => {
    const data: StatusData = {
      ...getEmptyData(),
      tenants: [
        { id: "t1", name: "Tenant 1" },
        { id: "t2", name: "Tenant 2" }
      ],
      selectedTenantId: "t1",
      summary: {
        latestRun: { status: "running", started_at: new Date("2026-01-01T00:00:00Z"), finished_at: null },
        openFindingsBySeverity: [{ severity: "high", count: 5 }],
        pendingArtifactsCount: 2
      }
    };

    const html = renderStatusHtml(data);

    // Tenant nav
    expect(html).toContain('href="/?tenant_id=t1"');
    expect(html).toContain('href="/?tenant_id=t2"');
    expect(html).toContain('Tenant 1');
    expect(html).toContain('Tenant 2');
    expect(html).toContain('class="active">Tenant 1</a>');

    // Summary strip
    expect(html).toContain("Latest Run");
    expect(html).toContain("running"); // latestRun status
    expect(html).toContain("Open Findings");
    expect(html).toContain("5 high"); // openFindingsBySeverity
    expect(html).toContain("Pending Artifacts");
    expect(html).toContain("2"); // pendingArtifactsCount
  });
});
