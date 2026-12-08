import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchMetricDimensions, fetchMetricSeries } from "@/lib/metrics-data";
import { fieldLabel } from "@/lib/finding-presentation";
import { MetricTrend, type MetricDefinition } from "@/components/AnalyticsPage";
import { TechnicalNav } from "@/components/TechnicalNav";

export const dynamic = "force-dynamic";

const METRICS: MetricDefinition[] = [
  { key: "psi_cls", label: "Cumulative Layout Shift (CLS)", description: "Unitless layout shift score.", format: "number", color: "var(--seo)" },
  { key: "psi_inp", label: "Interaction to Next Paint (INP)", description: "Recorded duration in milliseconds.", format: "number", unit: "ms", color: "var(--seo)" },
  { key: "psi_lcp", label: "Largest Contentful Paint (LCP)", description: "Recorded duration in milliseconds.", format: "number", unit: "ms", color: "var(--seo)" },
  { key: "psi_performance_score", label: "Performance score", description: "Recorded PageSpeed performance score on a 0–100 scale.", format: "score", color: "var(--seo)" },
];

export default async function CoreWebVitalsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const groups = await Promise.all(METRICS.map(async metric => {
    const dimensions = await fetchMetricDimensions(db, tenant.id, metric.key);
    const series = await Promise.all(dimensions.map(async dimension => {
      // An empty hash would bypass filtering in the supplied contract. Never
      // substitute an unscoped read for a missing dimension identifier.
      if (!dimension.dimensions_hash) throw new Error("A recorded CWV dimension has no usable hash.");
      const points = await fetchMetricSeries(db, tenant.id, metric.key, 90, dimension.dimensions_hash);
      return { dimension, points };
    }));
    // Presentation order only; no invented desktop/mobile series or hashes.
    series.sort((a, b) => {
      const strategyOrder = (strategy: unknown) => strategy === "desktop" ? 0 : strategy === "mobile" ? 1 : 2;
      return strategyOrder(a.dimension.dimensions.strategy) - strategyOrder(b.dimension.dimensions.strategy) ||
        a.dimension.dimensions_hash.localeCompare(b.dimension.dimensions_hash, "en");
    });
    return { metric, series };
  }));

  return <div className="analytics-page technical-cwv">
    <header className="analytics-heading">
      <div className="analytics-tenant">{tenant.name}</div>
      <h1>Technical SEO · Core Web Vitals</h1>
      <p>Recorded PageSpeed observations, kept separate by device and their stored dimensions.</p>
    </header>
    <TechnicalNav current="cwv" />
    <p className="analytics-scope">Up to 90 latest stored observations per metric and dimension. Dates use UTC. Missing days are not treated as zero; lines connect consecutive days only. Source and strategy labels below come from the recorded dimensions.</p>
    {groups.map(({ metric, series }) => <section className="technical-metric-group" key={metric.key} aria-labelledby={`group-${metric.key}`}>
      <h2 id={`group-${metric.key}`}>{metric.label}</h2>
      {series.length === 0 ? <div className="technical-empty"><p>No dimensions or observations recorded for this metric.</p></div> : (
        <div className="technical-cwv-grid">
          {series.map(({ dimension, points }) => {
            const strategy = dimension.dimensions.strategy;
            const source = dimension.dimensions.source;
            const label = typeof strategy === "string" && strategy ? fieldLabel(strategy) : `Series ${dimension.dimensions_hash}`;
            const sourceLabel = typeof source === "string" && source ? ` · ${fieldLabel(source)}` : "";
            const metadata = Object.entries(dimension.dimensions).map(([key, value]) => `${fieldLabel(key)}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join(" · ");
            return <MetricTrend
              key={dimension.dimensions_hash}
              metric={{ ...metric, label: `${label}${sourceLabel}`, description: `${metric.description}${metadata ? ` ${metadata}` : ""}` }}
              series={points}
              idSuffix={dimension.dimensions_hash}
              headingLevel={3}
            />;
          })}
        </div>
      )}
    </section>)}
    <section className="technical-recommendations">
      <h2>Page speed recommendations</h2>
      <p>Review the paired task’s recorded artifacts, including their lint and approval status, in Content studio.</p>
      <Link href="/studio?kind=page_speed_recommendations">View page speed recommendations →</Link>
      <p className="analytics-note">Recommendations are task-level deliverables. This page does not attribute a draft to an individual metric observation or show a measured impact from implementing it.</p>
    </section>
  </div>;
}
