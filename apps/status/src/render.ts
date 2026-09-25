import type { StatusData } from "./data.js";

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return "";
  const s = typeof str === "string" ? str : String(str);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(d: Date | string | null): string {
  if (!d) return "-";
  if (typeof d === "string") return escapeHtml(d);
  if (d instanceof Date) {
    return escapeHtml(d.toISOString());
  }
  return escapeHtml(String(d));
}

function formatPeriodDate(d: Date | string | null): string {
  if (!d) return "-";
  if (typeof d === "string") return escapeHtml(d);
  if (d instanceof Date) {
    // pg parses DATE columns as a local-midnight Date object; toISOString() converts to
    // UTC first, which shifts the calendar date backward on any host east of UTC (e.g.
    // IST). Read back the same local y/m/d fields pg used to construct it instead.
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return escapeHtml(`${y}-${m}-${day}`);
  }
  return escapeHtml(String(d));
}

function formatJson(val: unknown): string {
  if (val === null || val === undefined) return "-";
  try {
    return escapeHtml(JSON.stringify(val));
  } catch {
    return escapeHtml(String(val));
  }
}

export function renderStatusHtml(data: StatusData): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Internal Status Dashboard</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.5;
      color: #1a202c;
      background-color: #f7fafc;
      margin: 0;
      padding: 24px;
    }
    h1 { margin-top: 0; font-size: 1.75rem; color: #2d3748; }
    h2 { font-size: 1.25rem; color: #4a5568; margin-top: 32px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; }
    .table-container { overflow-x: auto; background: #ffffff; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 24px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.875rem; text-align: left; }
    th { background-color: #edf2f7; color: #4a5568; font-weight: 600; padding: 10px 14px; border-bottom: 1px solid #e2e8f0; }
    td { padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #2d3748; word-break: break-word; }
    tr:nth-child(even) { background-color: #f8fafc; }
    .status-badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
    .status-completed, .status-success, .status-resolved { background: #c6f6d5; color: #22543d; }
    .status-failed, .status-error, .status-high, .status-critical { background: #fed7d7; color: #742a2a; }
    .status-running, .status-in_progress, .status-medium { background: #feebc8; color: #744210; }
    .status-pending, .status-low, .status-info { background: #e2e8f0; color: #4a5568; }
    .error-text { color: #e53e3e; font-family: monospace; white-space: pre-wrap; font-size: 0.8rem; }
    .code-text { font-family: monospace; font-size: 0.8rem; }
    .empty-state { padding: 16px; color: #a0aec0; font-style: italic; text-align: center; }

    .tenant-nav { margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; display: flex; flex-wrap: wrap; gap: 8px; }
    .tenant-nav a { display: inline-block; padding: 6px 12px; background: #edf2f7; color: #4a5568; text-decoration: none; border-radius: 4px; font-size: 0.875rem; font-weight: 500; }
    .tenant-nav a:hover { background: #e2e8f0; }
    .tenant-nav a.active { background: #4299e1; color: #ffffff; }

    .summary-strip { display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 32px; background: #ffffff; padding: 16px; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    .summary-item { flex: 1; min-width: 200px; padding: 12px; border: 1px solid #e2e8f0; border-radius: 4px; background: #f8fafc; }
    .summary-label { font-size: 0.75rem; text-transform: uppercase; color: #718096; font-weight: 600; margin-bottom: 8px; }
    .summary-value { font-size: 1.125rem; font-weight: 500; color: #2d3748; }
    .summary-subtext { font-size: 0.75rem; color: #718096; margin-top: 4px; }
    .findings-breakdown { display: flex; gap: 8px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <h1>Internal System Status</h1>

  <div class="tenant-nav">
    <a href="/" class="${!data.selectedTenantId ? "active" : ""}">All Tenants</a>
    ${data.tenants.map(t => `<a href="/?tenant_id=${escapeHtml(t.id)}" class="${t.id === data.selectedTenantId ? "active" : ""}">${escapeHtml(t.name)}</a>`).join("")}
  </div>

  ${data.summary ? `
  <div class="summary-strip">
    <div class="summary-item">
      <div class="summary-label">Latest Run</div>
      ${data.summary.latestRun ? `
        <div class="summary-value">
          <span class="status-badge status-${escapeHtml(data.summary.latestRun.status.toLowerCase())}">${escapeHtml(data.summary.latestRun.status)}</span>
        </div>
        <div class="summary-subtext">
          ${formatDate(data.summary.latestRun.started_at)}
          ${data.summary.latestRun.finished_at ? ` to ${formatDate(data.summary.latestRun.finished_at)}` : ''}
        </div>
      ` : '<div class="summary-value">-</div>'}
    </div>
    <div class="summary-item">
      <div class="summary-label">Open Findings</div>
      <div class="summary-value findings-breakdown">
        ${data.summary.openFindingsBySeverity.length > 0
          ? data.summary.openFindingsBySeverity.map(s => `<span class="status-badge status-${escapeHtml(s.severity.toLowerCase())}">${escapeHtml(s.count)} ${escapeHtml(s.severity)}</span>`).join("")
          : '0 Open Findings'}
      </div>
    </div>
    <div class="summary-item">
      <div class="summary-label">Pending Artifacts</div>
      <div class="summary-value">${escapeHtml(data.summary.pendingArtifactsCount)}</div>
      <div class="summary-subtext">requires review</div>
    </div>
  </div>
  ` : ""}

  <h2>Recent Runs (${data.runs.length})</h2>
  <div class="table-container">
    ${
      data.runs.length === 0
        ? '<div class="empty-state">No runs recorded</div>'
        : `<table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Tenant</th>
          <th>Cadence</th>
          <th>Trigger</th>
          <th>Status</th>
          <th>Started At</th>
          <th>Finished At</th>
        </tr>
      </thead>
      <tbody>
        ${data.runs
          .map(
            (r) => `<tr>
          <td class="code-text">${escapeHtml(r.id)}</td>
          <td>
            <div><strong>${escapeHtml(r.tenant_name)}</strong></div>
            <div class="code-text" style="font-size: 0.75em; color: #718096;">${escapeHtml(r.tenant_id)}</div>
          </td>
          <td>${escapeHtml(r.cadence)}</td>
          <td>${escapeHtml(r.trigger_source)}</td>
          <td><span class="status-badge status-${escapeHtml(r.status.toLowerCase())}">${escapeHtml(r.status)}</span></td>
          <td>${formatDate(r.started_at)}</td>
          <td>${formatDate(r.finished_at)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>`
    }
  </div>

  <h2>Job Run Steps (${data.steps.length})</h2>
  <div class="table-container">
    ${
      data.steps.length === 0
        ? '<div class="empty-state">No job run steps recorded</div>'
        : `<table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Run ID</th>
          <th>Tenant</th>
          <th>Task ID</th>
          <th>Step Name</th>
          <th>Status</th>
          <th>Attempts</th>
          <th>Last Error</th>
          <th>Created At</th>
        </tr>
      </thead>
      <tbody>
        ${data.steps
          .map(
            (s) => `<tr>
          <td class="code-text">${escapeHtml(s.id)}</td>
          <td class="code-text">${escapeHtml(s.run_id)}</td>
          <td>
            <div><strong>${escapeHtml(s.tenant_name)}</strong></div>
            <div class="code-text" style="font-size: 0.75em; color: #718096;">${escapeHtml(s.tenant_id)}</div>
          </td>
          <td>${escapeHtml(s.task_id)}</td>
          <td>${escapeHtml(s.step_name)}</td>
          <td><span class="status-badge status-${escapeHtml(s.status.toLowerCase())}">${escapeHtml(s.status)}</span></td>
          <td>${escapeHtml(s.attempts)}</td>
          <td>${s.last_error ? `<span class="error-text">${escapeHtml(s.last_error)}</span>` : "-"}</td>
          <td>${formatDate(s.created_at)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>`
    }
  </div>

  <h2>Findings (${data.findings.length})</h2>
  <div class="table-container">
    ${
      data.findings.length === 0
        ? '<div class="empty-state">No findings recorded</div>'
        : `<table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Tenant</th>
          <th>Task ID</th>
          <th>Type</th>
          <th>Severity</th>
          <th>Entity URL</th>
          <th>Detail</th>
          <th>First Seen At</th>
          <th>Last Seen At</th>
          <th>Resolved At</th>
        </tr>
      </thead>
      <tbody>
        ${data.findings
          .map(
            (f) => `<tr>
          <td class="code-text">${escapeHtml(f.id)}</td>
          <td>
            <div><strong>${escapeHtml(f.tenant_name)}</strong></div>
            <div class="code-text" style="font-size: 0.75em; color: #718096;">${escapeHtml(f.tenant_id)}</div>
          </td>
          <td>${escapeHtml(f.task_id)}</td>
          <td>${escapeHtml(f.finding_type)}</td>
          <td><span class="status-badge status-${escapeHtml(f.severity.toLowerCase())}">${escapeHtml(f.severity)}</span></td>
          <td>${f.entity_url ? escapeHtml(f.entity_url) : "-"}</td>
          <td class="code-text">${formatJson(f.detail)}</td>
          <td>${formatDate(f.first_seen_at)}</td>
          <td>${formatDate(f.last_seen_at)}</td>
          <td>${formatDate(f.resolved_at)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>`
    }
  </div>

  <h2>Metrics (${data.metrics.length})</h2>
  <div class="table-container">
    ${
      data.metrics.length === 0
        ? '<div class="empty-state">No metrics recorded</div>'
        : `<table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Tenant</th>
          <th>Task ID</th>
          <th>Metric Key</th>
          <th>Value</th>
          <th>Period Date</th>
          <th>Dimensions</th>
          <th>Observed At</th>
        </tr>
      </thead>
      <tbody>
        ${data.metrics
          .map(
            (m) => `<tr>
          <td class="code-text">${escapeHtml(m.id)}</td>
          <td>
            <div><strong>${escapeHtml(m.tenant_name)}</strong></div>
            <div class="code-text" style="font-size: 0.75em; color: #718096;">${escapeHtml(m.tenant_id)}</div>
          </td>
          <td>${escapeHtml(m.task_id)}</td>
          <td>${escapeHtml(m.metric_key)}</td>
          <td><strong>${escapeHtml(m.value)}</strong></td>
          <td>${formatPeriodDate(m.period_date)}</td>
          <td class="code-text">${formatJson(m.dimensions)}</td>
          <td>${formatDate(m.observed_at)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>`
    }
  </div>

  <h2>Artifacts (${data.artifacts.length})</h2>
  <div class="table-container">
    ${
      data.artifacts.length === 0
        ? '<div class="empty-state">No artifacts recorded</div>'
        : `<table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Tenant</th>
          <th>Kind</th>
          <th>Status</th>
          <th>Attempt Count</th>
          <th>Content Preview</th>
          <th>Action</th>
        </tr>
      </thead>
      <tbody>
        ${data.artifacts
          .map((a) => {
            // ponytail: audit-report/monthly-report never populate the
            // `content` column (that was added later for the ai_tell_lint
            // gate on blog-post-draft) - their real body is JSON stuffed
            // into `storage_ref` instead. Fall back to it so the preview
            // column isn't just "-" for every non-lint-gated report kind.
            const body = a.content || a.storage_ref;
            const preview = body ? (body.length > 100 ? body.substring(0, 100) + "..." : body) : "-";
            const canApprove = a.status === "pending_review" || a.status === "lint_failed";
            return `<tr>
          <td class="code-text">${escapeHtml(a.id)}</td>
          <td>
            <div><strong>${escapeHtml(a.tenant_name)}</strong></div>
            <div class="code-text" style="font-size: 0.75em; color: #718096;">${escapeHtml(a.tenant_id)}</div>
          </td>
          <td>${escapeHtml(a.kind)}</td>
          <td><span class="status-badge status-${escapeHtml(a.status.toLowerCase())}">${escapeHtml(a.status)}</span></td>
          <td>${escapeHtml(a.attempt_count)}</td>
          <td class="code-text">${escapeHtml(preview)}</td>
          <td>${canApprove ? `<form method="post" action="/artifacts/${escapeHtml(a.id)}/approve"><button type="submit">Approve</button></form>` : "-"}</td>
        </tr>`;
          })
          .join("")}
      </tbody>
    </table>`
    }
  </div>
</body>
</html>`;
}
