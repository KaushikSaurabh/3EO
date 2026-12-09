import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchMetricSeriesMulti, type MetricPoint } from "@/lib/metrics-data";
import { formatMetric, metricDate, prepareTrend, type MetricFormat } from "@/lib/metric-trend";
import { MetricChart } from "@/components/MetricChart";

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
          <p>{health ? "The first health score has not been worked out yet." : "No readings for this figure yet."}</p>
        </div>
      ) : (
        <>
          <div className="analytics-latest">
            <strong className="analytics-value">
              {latestPoints.length === 1 ? formatMetric(latestPoints[0].value, metric.format, false, metric.unit) : "—"}
            </strong>
            <span>{latestPoints.length === 1 ? "Latest reading" : "Several readings on this date"}<br />
              <time dateTime={latestDate}>{metricDate(latestDate!)}</time> · UTC
            </span>
          </div>
          <MetricChart
            points={trend.points}
            path={trend.path}
            areaPath={trend.areaPath}
            min={trend.min}
            max={trend.max}
            color={metric.color}
            format={metric.format}
            unit={metric.unit}
            headingId={headingId}
            description={`${trend.points.length} readings. Only consecutive days are joined by a line, and missing days are left empty. The exact values are in the table below.`}
          />
          {trend.ambiguousDates ? (
            <p className="analytics-note">Several readings share a date in this chart. They are shown as separate points.</p>
          ) : trend.points.length === 1 ? (
            <p className="analytics-note">One reading so far. A trend needs more dates.</p>
          ) : null}
          <details className="analytics-observations">
            <summary>View all {trend.points.length} readings</summary>
            <div className="analytics-table-wrap">
              <table>
                <caption className="visually-hidden">{metric.label}: dates and values</caption>
                <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Value{metric.format === "percent" ? " (fraction)" : metric.unit ? ` (${metric.unit})` : ""}</th></tr></thead>
                <tbody>{trend.points.map((point, index) => (
                  <tr key={index}><td><time dateTime={point.period_date}>{metricDate(point.period_date)}</time></td><td>{point.storedValue}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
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
    return <div><h1>No brand available</h1><p className="analytics-note">Your account has not been given access to a brand yet.</p></div>;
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
          <h2>No health score yet</h2>
          <p>No health scores have been worked out for this brand yet. The charts appear once they have.</p>
          <Link href="/">Return to Overview</Link>
        </section>
      ) : null}
      <p className="analytics-scope">Up to 90 of the latest readings for each figure. Dates use UTC. Missing days are not treated as zero; lines connect consecutive days only.</p>
      <div className="analytics-metrics">
        {metrics.map((metric) => <MetricTrend key={metric.key} metric={metric} series={series[metric.key]} health={health} />)}
      </div>
    </div>
  );
}
