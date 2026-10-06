import { db } from "@/lib/db";
import { fetchOverviewData } from "@/lib/overview-data";

// Live findings/runs/metrics, not static content - must be rendered per
// request, never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

const SEVERITY_COLOR: Record<string, string> = {
  critical: "var(--red)",
  error: "var(--red)",
  warning: "var(--orange)",
  medium: "var(--orange)",
  info: "var(--accent)",
};

export default async function OverviewPage() {
  const data = await fetchOverviewData(db);

  if (!data.tenant) {
    return (
      <div>
        <h1>No tenant found</h1>
        <p style={{ color: "var(--muted)" }}>The tenants table is empty - nothing to show yet.</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 4 }}>{data.tenant.name}</div>
      <h1 style={{ fontSize: 28, margin: "0 0 24px" }}>Overview</h1>

      <section style={{ display: "flex", gap: 24, marginBottom: 32 }}>
        <div style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 20, minWidth: 180 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>Composite health score</div>
          <div style={{ fontSize: 32, fontWeight: 700 }}>
            {data.healthScore ? Number(data.healthScore.value).toFixed(0) : "—"}
          </div>
          <div style={{ fontSize: 11, color: "var(--muted)" }}>
            {data.healthScore ? `as of ${data.healthScore.period_date}` : "no health-score run yet"}
          </div>
        </div>

        <div style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 20, minWidth: 180 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>Latest run</div>
          <div style={{ fontSize: 18, fontWeight: 600, textTransform: "capitalize" }}>{data.latestRun?.status ?? "no runs yet"}</div>
          <div style={{ fontSize: 11, color: "var(--muted)" }}>
            {data.latestRun ? new Date(data.latestRun.started_at).toLocaleString("en-US") : ""}
          </div>
        </div>
      </section>

      <h2 style={{ fontSize: 16, marginBottom: 12 }}>Open findings by severity</h2>
      {data.openFindingsBySeverity.length === 0 ? (
        <p style={{ color: "var(--muted)", fontSize: 13 }}>No open findings.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%", maxWidth: 420 }}>
          <tbody>
            {data.openFindingsBySeverity.map((row) => (
              <tr key={row.severity} style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "8px 0", textTransform: "capitalize" }}>
                  <span
                    style={{
                      display: "inline-block",
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: SEVERITY_COLOR[row.severity] ?? "var(--muted)",
                      marginRight: 8,
                    }}
                  />
                  {row.severity}
                </td>
                <td style={{ padding: "8px 0", textAlign: "right", fontWeight: 600 }}>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
