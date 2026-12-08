import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { ContentNav } from "@/components/ContentNav";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";
import { ArtifactRail } from "@/components/ArtifactRail";

export const dynamic = "force-dynamic";

export default async function OnPageContentHealthPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>SEO · On-page content health</h1>
      <p>Review recorded content health triage deliverables and their review status.</p>
    </header>
    <ContentNav current="health" />
    <div className="drafting-shape">
      <ArtifactRail tenantId={tenant.id} kind="content_health_triage" />
      <WorkspaceArtifacts
        tenantId={tenant.id}
        kind="content_health_triage"
        title="Content health triage"
        description="Open a recorded deliverable in Content studio to read its drafted text and lint output."
        emptyTitle="No content health triage artifacts recorded"
        emptyDescription="No content health triage deliverable has been recorded for this brand."
      />
    </div>
  </div>;
}
