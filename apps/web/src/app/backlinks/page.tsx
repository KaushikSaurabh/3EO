import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { SearchMetricSeries } from "@/components/SearchMetricSeries";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";

export const dynamic = "force-dynamic";

// Round 014: reuses SearchMetricSeries (round 008's generic
// dimension-aware metric+facts renderer, "research/competitive" shape)
// instead of a bespoke table - backlinks_summary's real shape (one value
// + extra dimension fields: rank, referringDomains, backlinksSpamScore)
// is exactly what that component already handles for keyword_search_volume.
export default async function BacklinksPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const artifacts = await WorkspaceArtifacts({
    tenantId: tenant.id,
    kind: "backlink_list",
    title: "Backlink lists",
    description: "Open a list to see every link: where it comes from, where it points, its anchor text and whether it passes authority.",
    emptyTitle: "No backlink lists yet",
    emptyDescription: "No backlink list has been prepared for this brand yet.",
  });

  return <div className="analytics-page backlinks-page">
    <header className="analytics-heading">
      <div className="analytics-tenant">{tenant.name}</div>
      <h1>SEO · Backlinks</h1>
      <p>How many sites link to this one, and the full lists of those links.</p>
    </header>
    <p className="analytics-note">Rank and spam score come with each summary. Rank here is a link-strength score, not a position in search results.</p>
    <SearchMetricSeries
      tenantId={tenant.id}
      metric={{ key: "backlinks_summary", label: "Total backlinks", description: "Total backlinks, with rank, referring domains and spam score alongside.", format: "number", color: "var(--seo)" }}
    />
    {artifacts}
  </div>;
}
