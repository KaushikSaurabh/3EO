import { clientNote, describeChange, formatValue, periodLabel, plural, type MonthlyReportView as Report, type ReportMetric } from "@/lib/report-view";
import { AI_PLATFORMS } from "@/lib/brand-setup";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// An AI assistant is shown by its product name ("Google AI Mode"), never by its stored id ("google-ai-mode").
const assistant = (id: string) => AI_PLATFORMS.find((p) => p.id === id)?.label ?? cap(id.replace(/[-_]+/g, " "));

function Measurement({ m, sectionId, showSample }: { m: ReportMetric; sectionId: string; showSample: boolean }) {
  const dim = m.dimension === null ? null : sectionId === "keywords" ? `“${m.dimension}”` : sectionId === "ai" ? assistant(m.dimension) : cap(m.dimension);
  return <>
    <div className="report-label">{m.label}{dim ? <span className="report-chip">{dim}</span> : null}{m.sample && showSample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</div>
    <div className="report-help">{m.help}</div>
  </>;
}

// A plain-language summary first, then one table per area. Every number is exactly what the report task
// computed; this component only words and formats it.
// `embedded` is for a page that already shows the heading and the headline figures.
export function MonthlyReportView({ report, embedded = false }: { report: Report; embedded?: boolean }) {
  const h = report.headline;
  const compared = h.improvedMetricsCount + h.declinedMetricsCount + h.unchangedMetricsCount;
  // The first month of data has nothing to compare with: say so once instead of "not comparable" on every row.
  const hasPrevious = report.sections.some((s) => s.metrics.some((m) => !m.sample && m.previous !== null));
  return <section className="studio-content report" aria-labelledby="report-heading">
    <h2 id="report-heading" className={embedded ? "visually-hidden" : undefined}>{periodLabel(report.period)} at a glance</h2>
    {!embedded && hasPrevious && compared > 0 ? <dl className="report-tiles">
      <div><dt>Got better</dt><dd>{h.improvedMetricsCount}</dd></div>
      <div><dt>Got worse</dt><dd>{h.declinedMetricsCount}</dd></div>
      <div><dt>Stayed the same</dt><dd>{h.unchangedMetricsCount}</dd></div>
      <div><dt>Sample figures, not counted</dt><dd>{h.sampleMetricsCount}</dd></div>
    </dl> : null}
    {!hasPrevious
      ? <p className="report-summary">This is the first period with data, so there is nothing earlier to compare it with yet. Comparisons start next month.</p>
      : compared > 0
      ? <p className="report-summary">Compared with {periodLabel(report.previousPeriod)}, {plural(h.improvedMetricsCount, "measurement")} got better, {h.declinedMetricsCount} got worse and {h.unchangedMetricsCount} stayed about the same.{h.sampleMetricsCount > 0 ? ` ${plural(h.sampleMetricsCount, "figure")} below ${h.sampleMetricsCount === 1 ? "is" : "are"} sample data and not counted.` : ""}</p>
      : <p className="report-summary">There is not enough data in both periods to compare them.</p>}
    {report.notes.length ? <ul className="report-notes" aria-label="Things to know before trusting these numbers">{report.notes.map((n) => <li key={n}>{clientNote(n)}</li>)}</ul> : null}
    {report.sections.map((section) => {
      const allSample = section.metrics.every((m) => m.sample);
      return <section key={section.id} className="report-section" aria-labelledby={`report-${section.id}`}>
      <h3 id={`report-${section.id}`}>{section.title}</h3>
      {allSample ? <p className="report-banner" role="note"><strong>Sample data.</strong> These figures are placeholders, not real measurements. Do not act on them.</p> : null}
      <div className="findings-table-wrap" role="region" aria-label={`${section.title} measurements`} tabIndex={0}>
        <table className="findings-table report-table report-table-fixed">
          <thead><tr><th scope="col">Measurement</th><th scope="col" className="report-num">{periodLabel(report.period)}</th>{hasPrevious ? <><th scope="col" className="report-num">{periodLabel(report.previousPeriod)}</th><th scope="col" className="report-change-col">Change</th></> : null}</tr></thead>
          <tbody>{section.metrics.map((m) => {
            const c = describeChange(m);
            return <tr key={`${m.key}-${m.dimension ?? ""}`}>
              <td><Measurement m={m} sectionId={section.id} showSample={!allSample} /></td>
              <td className="report-num">{formatValue(m.unit, m.current)}</td>
              {hasPrevious ? <>
                <td className="report-num">{formatValue(m.unit, m.previous)}</td>
                <td className="report-change-col"><span className={`report-change report-change-${m.sample ? "unknown" : m.direction}`}>{c.label}</span>{c.detail ? <span className="report-help"> {c.detail}</span> : null}{m.lowVolume && !m.sample ? <span className="report-help"> (small numbers)</span> : null}</td>
              </> : null}
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>;
    })}
  </section>;
}
