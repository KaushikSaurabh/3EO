import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { GeoNav } from "@/components/GeoNav";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";
import { ArtifactRail } from "@/components/ArtifactRail";

export const dynamic = "force-dynamic";

// Round 015: moved here from round 014's research-shape scope -
// competitor_battlecard is artifact-only (no findings, no metric), so it
// fits the drafting shape's real artifact-rail pattern, not a forced
// metric-chart layout.
export default async function BattlecardsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>GEO · Competitor battlecards</h1>
      <p>Review recorded competitor battlecard deliverables and their lint and approval status.</p>
    </header>
    <GeoNav current="battlecards" />
    <div className="drafting-shape">
      <ArtifactRail tenantId={tenant.id} kind="competitor_battlecard" relatedLinks={[{ href: "/ai/citation-tracking", label: "Inspect AI citation tracking findings" }]} />
      <WorkspaceArtifacts
        tenantId={tenant.id}
        kind="competitor_battlecard"
        title="Recorded battlecards"
        description="Open a recorded battlecard in Content studio to inspect its content and review record. A battlecard is a task-level deliverable; it is not evidence of a citation gain or an implemented change."
        emptyTitle="No competitor battlecard observations recorded yet"
        emptyDescription="No competitor battlecard artifact has been recorded for this brand."
      />
    </div>
  </div>;
}
