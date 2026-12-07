import Link from "next/link";
import { db } from "@/lib/db";
import { fetchOverviewData } from "@/lib/overview-data";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchMetricSeries } from "@/lib/metrics-data";
import { SeverityLabel } from "@/components/SeverityLabel";
import { MetricTrend } from "@/components/AnalyticsPage";
import { Sparkline } from "@/components/Sparkline";

// Live findings/runs/metrics, not static content - must be rendered per
// request, never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

const PILLARS = [
  { key: "health_score_seo" as const, label: "SEO", dotClass: "pillar-dot", color: "var(--seo)" },
  { key: "health_score_aeo" as const, label: "AEO", dotClass: "pillar-dot aeo", color: "var(--violet)" },
  { key: "health_score_geo" as const, label: "GEO", dotClass: "pillar-dot geo", color: "var(--geo)" },
];

export default async function OverviewPage() {
  const brand = await fetchPilotTenant(db);
  if (!brand) {
    return (
      <div>
        <h1>No brand available</h1>
        <p className="finding-muted">Your account has not been given access to a brand yet.</p>
      </div>
    );
  }
  const data = await fetchOverviewData(db, brand);
  if (!data.tenant) return null; // unreachable: fetchOverviewData always echoes the authorized brand

  // The history column reuses the exact trend used everywhere else
  // (composite-health). The three pillar rows get a real sparkline each
  // (same fetchMetricSeries call, just plotted small) instead of a bare
  // number - the full per-pillar trend is one click away at
  // /composite-health either way.
  const [healthHistory, seoHistory, aeoHistory, geoHistory] = await Promise.all([
    fetchMetricSeries(db, data.tenant.id, "health_score_overall", 90),
    fetchMetricSeries(db, data.tenant.id, "health_score_seo", 90),
    fetchMetricSeries(db, data.tenant.id, "health_score_aeo", 90),
    fetchMetricSeries(db, data.tenant.id, "health_score_geo", 90),
  ]);
  const pillarHistory: Record<typeof PILLARS[number]["key"], typeof healthHistory> = {
    health_score_seo: seoHistory, health_score_aeo: aeoHistory, health_score_geo: geoHistory,
  };
  const sortedValues = (series: typeof healthHistory) =>
    [...series].sort((a, b) => a.period_date.localeCompare(b.period_date)).map((point) => Number(point.value));

  return (
    <div>
      <div className="overview-tenant">{data.tenant.name}</div>
      <h1 className="overview-heading">Overview</h1>

      {/* Round 016: real health-stage, adapted from signal/signal.css's
          .health-stage (220px summary + flexible history + breakdown) -
          Signal's own fixture always shows a score; ours is honestly
          empty right now (no health-score run yet in this pilot), same
          wording /composite-health already established. */}
      <section className="overview-health-stage" aria-label="Composite health">
        <div className="overview-health-summary">
          <span className="drafting-rail-eyebrow">Composite health</span>
          <div className="health-score">
            {data.healthScore ? Number(data.healthScore.value).toFixed(0) : "—"}
            <span>/100</span>
          </div>
          <p className="overview-stat-meta">
            {data.healthScore ? `as of ${data.healthScore.period_date}` : "no health-score run yet"}
          </p>
          <Link href="/composite-health" className="text-button-link">Score breakdown →</Link>
        </div>
        <div className="overview-health-history">
          <MetricTrend
            metric={{ key: "health_score_overall", label: "Health over time", description: "Composite health score, daily observations.", format: "score", color: "var(--accent)" }}
            series={healthHistory}
            health
            headingLevel={3}
          />
        </div>
        <div className="overview-health-breakdown">
          {PILLARS.map((pillar) => {
            const score = data.pillarScores[pillar.key];
            const values = sortedValues(pillarHistory[pillar.key]);
            return (
              <Link key={pillar.key} href="/composite-health" className="health-line">
                <div>
                  <span className={pillar.dotClass} aria-hidden="true" /> {pillar.label}
                </div>
                <Sparkline values={values} color={pillar.color} />
                <strong>{score ? Number(score.value).toFixed(0) : "—"}</strong>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Real work-grid analog: the actionable findings signal (bigger,
          left) beside a real latest-run status (narrower, right) - no
          invented "next action" recommendation or "daily brief" activity
          narrative, since neither has real data behind it. */}
      <div className="overview-work-grid">
        <section className="overview-findings">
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
          <Link href="/opportunities" className="text-button-link">Go to Work queue →</Link>
        </section>
        <aside className="overview-stat">
          <div className="overview-stat-label">Latest run</div>
          <div className="overview-stat-value status">{data.latestRun?.status ?? "no runs yet"}</div>
          <div className="overview-stat-meta">
            {data.latestRun ? new Date(data.latestRun.started_at).toLocaleString("en-US") : ""}
          </div>
        </aside>
      </div>
    </div>
  );
}
