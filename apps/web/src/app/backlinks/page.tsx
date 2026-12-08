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
    description: "Open a recorded list in Content studio to inspect its target, fetch time and backlink rows, including source and destination URLs, anchor text, follow status and recorded risk fields. Review status does not establish that a backlink was changed.",
    emptyTitle: "No backlink lists recorded",
    emptyDescription: "No backlink list artifact has been recorded for this brand.",
  });

  return <div className="analytics-page backlinks-page">
    <header className="analytics-heading">
      <div className="analytics-tenant">{tenant.name}</div>
      <h1>SEO · Backlinks</h1>
      <p>Inspect recorded backlink audit summaries and open the full backlink lists for review.</p>
    </header>
    <p className="analytics-note">Rank and spam score are the values recorded with each summary. Rank is not a keyword position, and this page does not infer a rating or risk threshold from either score.</p>
    <SearchMetricSeries
      tenantId={tenant.id}
      metric={{ key: "backlinks_summary", label: "Total backlinks", description: "Recorded total backlink count, with rank/referring domains/spam score as supporting fields.", format: "number", color: "var(--seo)" }}
    />
    {artifacts}
  </div>;
}
