import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactsStatusBreakdown } from "@/lib/artifacts-data";
import { ARTIFACT_STATUS } from "@/lib/artifact-presentation";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No tenant found</h1><p className="finding-muted">The tenants table is empty - nothing to show yet.</p></div>;

  const [monthly, audit, monthlyStatus, auditStatus] = await Promise.all([
    WorkspaceArtifacts({
      tenantId: tenant.id,
      kind: "monthly_report",
      title: "Monthly reports",
      description: "Compiled summaries of recorded findings and metrics for each reporting period. Open a report in Content studio to inspect its stored content and review record.",
      emptyTitle: "No monthly reports recorded",
      emptyDescription: "No monthly report artifact has been recorded for this brand.",
    }),
    WorkspaceArtifacts({
      tenantId: tenant.id,
      kind: "audit_report",
      title: "Audit reports",
      description: "Compiled audit deliverables for each reporting period. Open a report in Content studio to inspect its structured fields and expand or collapse the recorded findings tables.",
      emptyTitle: "No audit reports recorded",
      emptyDescription: "No audit report artifact has been recorded for this brand.",
    }),
    fetchArtifactsStatusBreakdown(db, tenant.id, { kind: "monthly_report" }),
    fetchArtifactsStatusBreakdown(db, tenant.id, { kind: "audit_report" }),
  ]);

  // Two real kinds merged into one combined rail (Reports is one page
  // about two report kinds, not two independent workspaces - unlike
  // ArtifactRail's other single-kind consumers).
  const combined = new Map<string, number>();
  for (const row of [...monthlyStatus, ...auditStatus]) combined.set(row.status, (combined.get(row.status) ?? 0) + row.count);
  const breakdown = Array.from(combined, ([status, count]) => ({ status: status as keyof typeof ARTIFACT_STATUS, count })).sort((a, b) => b.count - a.count);
  const total = breakdown.reduce((sum, row) => sum + row.count, 0);

  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Reports</h1>
      <p>Compiled deliverables, organized by report kind and reporting period. Status and generation timestamps reflect the stored review record.</p>
    </header>
    <div className="drafting-shape">
      <aside className="drafting-rail">
        <span className="drafting-rail-eyebrow">Recorded reports</span>
        <div className="drafting-rail-stat">{total}</div>
        <p className="drafting-rail-note">{total === 0 ? "No reports recorded yet." : "Monthly and audit reports combined."}</p>
        <h2>Review status</h2>
        {breakdown.length === 0 ? <p className="monitor-rail-empty">Nothing to break down yet.</p> : <ul className="monitor-severity-list">
          {breakdown.map(row => <li key={row.status}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span aria-hidden="true" className="finding-severity-dot" style={{ background: ARTIFACT_STATUS[row.status].color }} />
              {ARTIFACT_STATUS[row.status].label}
            </span>
            <span className="monitor-severity-count">{row.count}</span>
          </li>)}
        </ul>}
      </aside>
      <div>
        {monthly}
        {audit}
      </div>
    </div>
  </div>;
}
