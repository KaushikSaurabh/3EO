import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchMetricSeriesMulti, type MetricPoint } from "@/lib/metrics-data";
import { formatMetric, metricDate, prepareTrend, type MetricFormat } from "@/lib/metric-trend";

export interface MetricDefinition {
  key: string;
  label: string;
  description: string;
  format: MetricFormat;
  color: string;
  unit?: string;
}

export function MetricTrend({ metric, series, health = false, idSuffix, headingLevel = 2 }: {
  metric: MetricDefinition; series: MetricPoint[]; health?: boolean; idSuffix?: string; headingLevel?: 2 | 3;
}) {
  const trend = prepareTrend(series, metric.format);
  const latestDate = trend?.points[trend.points.length - 1].period_date;
  const latestPoints = trend?.points.filter((point) => point.period_date === latestDate) ?? [];
  const headingId = `metric-${metric.key}${idSuffix === undefined ? "" : `-${encodeURIComponent(idSuffix)}`}`;
  const Heading = headingLevel === 3 ? "h3" : "h2";

  return (
    <section className="analytics-metric" aria-labelledby={headingId}>
      <Heading id={headingId}>{metric.label}</Heading>
      <p className="analytics-description">{metric.description}</p>
      {!trend ? (
        <div className="analytics-empty-metric">
          <span className="analytics-value">—</span>
          <p>{health ? "no health-score run yet" : "No observations recorded for this metric."}</p>
        </div>
      ) : (
        <>
          <div className="analytics-latest">
            <strong className="analytics-value">
              {latestPoints.length === 1 ? formatMetric(latestPoints[0].value, metric.format, false, metric.unit) : "—"}
            </strong>
            <span>{latestPoints.length === 1 ? "Latest observation" : "Multiple observations; no combined value"}<br />
              <time dateTime={latestDate}>{metricDate(latestDate!)}</time> · UTC
            </span>
          </div>
          <svg className="analytics-chart" viewBox="0 0 560 210" role="img" aria-labelledby={`${headingId}-chart-title ${headingId}-chart-description`}>
            <title id={`${headingId}-chart-title`}>{metric.label} over time</title>
            <desc id={`${headingId}-chart-description`}>
              {trend.points.length} recorded observations. Only consecutive daily observations are connected.
              Missing days are not filled. Exact values are available in the observations table below.
            </desc>
            {[trend.max, (trend.max + trend.min) / 2, trend.min].map((value, index) => (
              <g key={index}>
                <line x1="64" x2="542" y1={16 + index * 81} y2={16 + index * 81} className="analytics-gridline" />
                <text x="55" y={20 + index * 81} textAnchor="end" className="analytics-axis">{formatMetric(value, metric.format, true)}</text>
              </g>
            ))}
            <path d={trend.path} fill="none" stroke={metric.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
            {trend.points.map((point, index) => (
              <circle key={index} cx={point.x} cy={point.y} r="3.5" fill={metric.color} stroke="var(--paper)" strokeWidth="1">
                <title>{metricDate(point.period_date)}: {formatMetric(point.value, metric.format, false, metric.unit)}</title>
              </circle>
            ))}
            {trend.points[0].time === trend.points[trend.points.length - 1].time ? (
              <text x="303" y="203" textAnchor="middle" className="analytics-axis">{metricDate(trend.points[0].period_date)}</text>
            ) : (
              <>
                <text x="64" y="203" className="analytics-axis">{metricDate(trend.points[0].period_date)}</text>
                <text x="542" y="203" textAnchor="end" className="analytics-axis">{metricDate(trend.points[trend.points.length - 1].period_date)}</text>
              </>
            )}
          </svg>
          {trend.ambiguousDates ? (
            <p className="analytics-note">Multiple observations share a date within this chart. Points are shown separately without a joined trend or combined value.</p>
          ) : trend.points.length === 1 ? (
            <p className="analytics-note">One observation recorded. A trend needs more dates.</p>
          ) : null}
          <details className="analytics-observations">
            <summary>View {trend.points.length} recorded observations</summary>
            <div className="analytics-table-wrap">
              <table>
                <caption className="visually-hidden">{metric.label}: recorded dates and stored numeric values</caption>
                <thead><tr><th scope="col">Period date (UTC)</th><th scope="col">Stored value{metric.format === "percent" ? " (fraction)" : metric.unit ? ` (${metric.unit})` : ""}</th></tr></thead>
                <tbody>{trend.points.map((point, index) => (
                  <tr key={index}><td><time dateTime={point.period_date}>{metricDate(point.period_date)}</time></td><td>{point.storedValue}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
      <code className="analytics-key">{metric.key}</code>
      {/* "none" is a real recorded dimensions_hash meaning "no real series
          identity" (confirmed: backlinks_summary) - showing it as a
          "Dimension: none" badge would leak an internal value as if it
          were a meaningful label. */}
      {idSuffix === undefined || idSuffix === "none" ? null : <code className="technical-series-id">Dimension: {idSuffix}</code>}
    </section>
  );
}

export async function AnalyticsPage({ title, description, metrics, health = false, navigation }: {
  title: string; description: string; metrics: MetricDefinition[]; health?: boolean; navigation?: ReactNode;
}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) {
    return <div><h1>No tenant found</h1><p className="analytics-note">The tenants table is empty - nothing to show yet.</p></div>;
  }
  const series = await fetchMetricSeriesMulti(db, tenant.id, metrics.map((metric) => metric.key), 90);
  const emptyHealth = health && metrics.every((metric) => series[metric.key].length === 0);
  return (
    <div className="analytics-page">
      <header className="analytics-heading">
        <div className="analytics-tenant">{tenant.name}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      {navigation}
      {emptyHealth ? (
        <section className="analytics-empty" aria-label="Health score availability">
          <h2>no health-score run yet</h2>
          <p>No composite or pillar scores are recorded for this brand. These charts will show recorded scores when they become available.</p>
          <Link href="/">Return to Overview</Link>
        </section>
      ) : null}
      <p className="analytics-scope">Up to 90 latest stored observations per metric. Dates use UTC. Missing days are not treated as zero; lines connect consecutive days only.</p>
      <div className="analytics-metrics">
        {metrics.map((metric) => <MetricTrend key={metric.key} metric={metric} series={series[metric.key]} health={health} />)}
      </div>
    </div>
  );
}
