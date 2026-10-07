import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No tenant found</h1><p className="finding-muted">The tenants table is empty - nothing to show yet.</p></div>;

  const [monthly, audit] = await Promise.all([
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
  ]);

  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Reports</h1>
      <p>Compiled deliverables, organized by report kind and reporting period. Status and generation timestamps reflect the stored review record.</p>
    </header>
    {monthly}
    {audit}
  </div>;
}
