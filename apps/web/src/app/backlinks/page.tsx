import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchMetricSeriesWithDimensions } from "@/lib/metrics-data";
import { formatMetric, metricDate } from "@/lib/metric-trend";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";

export const dynamic = "force-dynamic";

function SnapshotValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="finding-muted">Not recorded</span>;
  if ((typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) {
    return <span className="finding-muted">Invalid recorded value</span>;
  }
  return <>{formatMetric(Number(value), "number")}</>;
}

export default async function BacklinksPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No tenant found</h1><p className="finding-muted">The tenants table is empty - nothing to show yet.</p></div>;

  const [snapshots, artifacts] = await Promise.all([
    fetchMetricSeriesWithDimensions(db, tenant.id, "backlinks_summary", 90),
    WorkspaceArtifacts({
      tenantId: tenant.id,
      kind: "backlink_list",
      title: "Backlink lists",
      description: "Open a recorded list in Content studio to inspect its target, fetch time and backlink rows, including source and destination URLs, anchor text, follow status and recorded risk fields. Review status does not establish that a backlink was changed.",
      emptyTitle: "No backlink lists recorded",
      emptyDescription: "No backlink list artifact has been recorded for this brand.",
    }),
  ]);

  return <div className="analytics-page backlinks-page">
    <header className="analytics-heading">
      <div className="analytics-tenant">{tenant.name}</div>
      <h1>SEO · Backlinks</h1>
      <p>Inspect recorded backlink audit summaries and open the full backlink lists for review.</p>
    </header>
    <section aria-labelledby="backlinks-summary-heading">
      <h2 id="backlinks-summary-heading">Backlink summary snapshots</h2>
      <p className="analytics-scope">{snapshots.length} recorded {snapshots.length === 1 ? "snapshot" : "snapshots"} shown · up to the 90 most recent observations, newest first. Dates use UTC. Missing dates are not treated as zero; no daily measurements or trend are inferred.</p>
      <p className="analytics-note">Rank and spam score are the values recorded with each summary. Rank is not a keyword position, and this page does not infer a rating or risk threshold from either score.</p>
      {snapshots.length ? <div className="findings-table-wrap" role="region" tabIndex={0} aria-label="Backlink summary snapshots">
        <table className="findings-table backlinks-snapshot-table">
          <caption className="visually-hidden">Recorded backlink summary snapshots</caption>
          <thead><tr>
            <th scope="col">Period (UTC)</th><th scope="col">Total backlinks</th><th scope="col">Recorded rank</th><th scope="col">Referring domains</th><th scope="col">Backlinks spam score</th>
          </tr></thead>
          <tbody>{snapshots.map(point => <tr key={point.period_date}>
            <td className="finding-date"><time dateTime={point.period_date}>{metricDate(point.period_date)}</time></td>
            <td><SnapshotValue value={point.value} /></td>
            <td><SnapshotValue value={point.dimensions.rank} /></td>
            <td><SnapshotValue value={point.dimensions.referringDomains} /></td>
            <td><SnapshotValue value={point.dimensions.backlinksSpamScore} /></td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="technical-empty"><h3>No backlink summary snapshots recorded</h3><p>No backlink summary metric has been recorded for this brand.</p></div>}
    </section>
    {artifacts}
  </div>;
}
