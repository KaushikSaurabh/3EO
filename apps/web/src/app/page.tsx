import { db } from "@/lib/db";
import { fetchOverviewData } from "@/lib/overview-data";
import { SeverityLabel } from "@/components/SeverityLabel";

// Live findings/runs/metrics, not static content - must be rendered per
// request, never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const data = await fetchOverviewData(db);

  if (!data.tenant) {
    return (
      <div>
        <h1>No tenant found</h1>
        <p className="finding-muted">The tenants table is empty - nothing to show yet.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="overview-tenant">{data.tenant.name}</div>
      <h1 className="overview-heading">Overview</h1>

      <section className="overview-stats">
        <div className="overview-stat">
          <div className="overview-stat-label">Composite health score</div>
          <div className="overview-stat-value">
            {data.healthScore ? Number(data.healthScore.value).toFixed(0) : "—"}
          </div>
          <div className="overview-stat-meta">
            {data.healthScore ? `as of ${data.healthScore.period_date}` : "no health-score run yet"}
          </div>
        </div>

        <div className="overview-stat">
          <div className="overview-stat-label">Latest run</div>
          <div className="overview-stat-value status">{data.latestRun?.status ?? "no runs yet"}</div>
          <div className="overview-stat-meta">
            {data.latestRun ? new Date(data.latestRun.started_at).toLocaleString("en-US") : ""}
          </div>
        </div>
      </section>

      <div className="overview-findings">
        <h2>Open findings by severity</h2>
        {data.openFindingsBySeverity.length === 0 ? (
          <p className="finding-muted" style={{ fontSize: 13 }}>No open findings.</p>
        ) : (
          <table className="overview-findings-table">
            <tbody>
              {data.openFindingsBySeverity.map((row) => (
                <tr key={row.severity}>
                  <td><SeverityLabel severity={row.severity} /></td>
                  <td>{row.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
