import { db } from "@/lib/db";
import { fetchMetricDimensions, fetchMetricSeriesWithDimensions, type MetricPointWithDimensions } from "@/lib/metrics-data";
import { fieldLabel } from "@/lib/finding-presentation";
import { formatMetric, metricDate } from "@/lib/metric-trend";
import { MetricTrend, type MetricDefinition } from "@/components/AnalyticsPage";

function RecordedValue({ value }: { value: unknown }) {
  if (value === undefined) return <span className="finding-muted">Not recorded</span>;
  if (value === null) return <span className="finding-muted">No value recorded</span>;
  return <>{typeof value === "number" ? formatMetric(value, "number") : typeof value === "object" ? JSON.stringify(value) : String(value)}</>;
}

function CpcValue({ dimensions }: { dimensions: Record<string, unknown> }) {
  if (dimensions.cpc === null) return <span className="finding-muted">No CPC data available</span>;
  return <RecordedValue value={dimensions.cpc} />;
}

function KeywordFacts({ points }: { points: MetricPointWithDimensions[] }) {
  // Use each dated observation's fields, not one arbitrarily discovered payload.
  const ordered = [...points].sort((a, b) => b.period_date.localeCompare(a.period_date, "en"));
  const latest = ordered[0];
  if (!latest) return <p className="analytics-note">Cost per click and competition have no dated readings.</p>;
  const ambiguous = ordered.filter(point => point.period_date === latest.period_date).length > 1;
  return <div className="search-series-details">
    {ambiguous ? <p className="analytics-note">Several readings share the latest date. Each one is listed below.</p> : <dl className="search-keyword-facts">
      <div><dt>Latest cost per click</dt><dd><CpcValue dimensions={latest.dimensions} /></dd></div>
      <div><dt>Latest competition</dt><dd><RecordedValue value={latest.dimensions.competition} /></dd></div>
    </dl>}
    <p className="analytics-note">Cost per click is shown without a currency.</p>
    <details className="analytics-observations">
      <summary>View dated CPC and competition</summary>
      <div className="analytics-table-wrap">
        <table className="search-keyword-table">
          <caption className="visually-hidden">Keyword, cost per click and competition for each reading</caption>
          <thead><tr><th scope="col">Period (UTC)</th><th scope="col">Keyword</th><th scope="col">CPC</th><th scope="col">Competition</th></tr></thead>
          <tbody>{ordered.map((point, index) => <tr key={index}>
            <td><time dateTime={point.period_date}>{metricDate(point.period_date)}</time></td>
            <td><RecordedValue value={point.dimensions.keyword} /></td>
            <td><CpcValue dimensions={point.dimensions} /></td>
            <td><RecordedValue value={point.dimensions.competition} /></td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </div>;
}

export async function SearchMetricSeries({ tenantId, metric }: { tenantId: string; metric: MetricDefinition }) {
  const dimensions = await fetchMetricDimensions(db, tenantId, metric.key);
  // Discovery groups by hash AND payload; CPC changes can repeat a hash.
  const hashes = Array.from(new Set(dimensions.map(dimension => dimension.dimensions_hash)));
  if (hashes.some(hash => !hash)) throw new Error("A recorded search metric dimension has no usable hash.");
  const series = await Promise.all(hashes.map(async hash => ({
    hash, points: await fetchMetricSeriesWithDimensions(db, tenantId, metric.key, 90, hash),
  })));
  const keyword = metric.key === "keyword_search_volume";
  return <section className="search-metric-group" aria-labelledby={`search-group-${metric.key}`}>
    <h2 id={`search-group-${metric.key}`}>{metric.label}</h2>
    {metric.key === "serp_rank_position" ? <p className="analytics-note">This figure is shared by rank tracking and the competitor benchmark, so the series below cover both.</p> : null}
    {series.length === 0 ? <div className="technical-empty"><h3>No readings yet</h3><p>Nothing has been measured for this brand yet.</p></div> : <div className="analytics-metrics">
      {series.map(({ hash, points }) => {
        const latest = [...points].sort((a, b) => b.period_date.localeCompare(a.period_date, "en"))[0];
        const recorded = latest?.dimensions ?? dimensions.find(dimension => dimension.dimensions_hash === hash)!.dimensions;
        // "none" is a real recorded dimensions_hash (confirmed: backlinks_summary,
        // single undimensioned series) - it means "no real series identity", not
        // a series literally named "none", so fall back to the metric's own label.
        const label = keyword && typeof recorded.keyword === "string" && recorded.keyword ? recorded.keyword : hash === "none" ? metric.label : `Series ${hash}`;
        return <div className="search-series" key={hash}>
          <MetricTrend metric={{ ...metric, label }} series={points} idSuffix={hash} headingLevel={3} />
          {keyword ? <KeywordFacts points={points} /> : <dl className="search-recorded-dimensions">
            {Object.entries(recorded).map(([key, value]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd><RecordedValue value={value} /></dd></div>)}
          </dl>}
        </div>;
      })}
    </div>}
  </section>;
}
