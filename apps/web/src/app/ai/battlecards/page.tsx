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
      <p>Battlecards compare the brand with each competitor. Open one to read it and approve it.</p>
    </header>
    <GeoNav current="battlecards" />
    <div className="drafting-shape">
      <ArtifactRail tenantId={tenant.id} kind="competitor_battlecard" relatedLinks={[{ href: "/ai/citation-tracking", label: "Inspect AI citation tracking findings" }]} />
      <WorkspaceArtifacts
        tenantId={tenant.id}
        kind="competitor_battlecard"
        title="Battlecards"
        description="Open a battlecard to read it and approve it. A battlecard is a briefing, so approving one changes nothing on the site."
        emptyTitle="No competitor battlecards yet"
        emptyDescription="No battlecard has been prepared for this brand yet."
      />
    </div>
  </div>;
}
