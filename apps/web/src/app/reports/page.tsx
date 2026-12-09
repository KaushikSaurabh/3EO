import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactDetail, fetchArtifactsList, type ArtifactListItem } from "@/lib/artifacts-data";
import { artifactPayload } from "@/lib/artifact-presentation";
import { ArtifactStatus } from "@/components/ArtifactStatus";
import { TIER_TEXT, describeChange, formatValue, parseAuditReport, parseMonthlyReport, periodLabel, plural, shortDate, type ReportMetric, type Tier } from "@/lib/report-view";

export const dynamic = "force-dynamic";

const TIERS: Tier[] = ["attention", "worth", "info"];
const period = periodLabel;

// The stored report, read the same way its own page reads it. An older format gives null and the page says less.
async function stored<T>(tenantId: string, item: ArtifactListItem | undefined, parse: (value: unknown) => T | null): Promise<T | null> {
  if (!item) return null;
  const detail = await fetchArtifactDetail(db, tenantId, item.id);
  const payload = detail ? artifactPayload(detail) : null;
  return payload?.type === "structured" ? parse(payload.value) : null;
}

function Movers({ title, metrics, tone, none }: { title: string; metrics: ReportMetric[]; tone: "good" | "bad"; none: string }) {
  return <>
    <h3 className="reports-movers-title">{title}</h3>
    {metrics.length ? <dl className="overview-work overview-vitals">
      {metrics.map((m) => {
        const change = describeChange(m);
        return <div key={`${m.key}-${m.dimension ?? ""}`}>
          <dt>{m.label}{m.dimension ? ` (${m.dimension})` : ""}</dt>
          <dd>{formatValue(m.unit, m.current)} <span className={`activity-result activity-result-${tone}`}>{change.label}{change.detail ? `, ${change.detail}` : ""}</span></dd>
        </div>;
      })}
    </dl> : <p className="finding-muted">{none}</p>}
  </>;
}

export default async function ReportsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  // ponytail: the 50 newest of each kind cover the counts at one report a month; a count query if that ever changes.
  const [monthly, audit] = await Promise.all([
    fetchArtifactsList(db, tenant.id, { kind: "monthly_report" }, 50, 0),
    fetchArtifactsList(db, tenant.id, { kind: "audit_report" }, 50, 0),
  ]);
  // The latest report is the one covering the most recent period, not the one prepared last: an earlier
  // period can be prepared again later. The list arrives newest-prepared first, and the sort keeps that order within a period.
  const byPeriod = (items: ArtifactListItem[]) => [...items].sort((x, y) => y.period_end.localeCompare(x.period_end));
  const newestMonthly = byPeriod(monthly.items)[0] as ArtifactListItem | undefined, newestAudit = byPeriod(audit.items)[0] as ArtifactListItem | undefined;
  // Reports approved before the current layout carry no per-figure detail, so the figures come from the most
  // recent report that has it. ponytail: looks at the three most recent periods, no further.
  async function readable<T>(items: ArtifactListItem[], parse: (value: unknown) => T | null) {
    for (const item of byPeriod(items).slice(0, 3)) {
      const view = await stored(tenant!.id, item, parse);
      if (view) return { item, view };
    }
    return null;
  }
  const [monthlyFigures, auditFigures] = await Promise.all([readable(monthly.items, parseMonthlyReport), readable(audit.items, parseAuditReport)]);
  const report = monthlyFigures?.view ?? null, issues = auditFigures?.view ?? null;
  const latestMonthly = monthlyFigures?.item ?? newestMonthly, latestAudit = auditFigures?.item ?? newestAudit;
  const covers = (item: ArtifactListItem) => period({ start: item.period_start, end: item.period_end });
  const all = [...monthly.items, ...audit.items];
  // One row per period, newest period first. Each list arrives newest-prepared first, so the first report
  // found for a period is the current one.
  const periods = new Map<string, { key: string; start: string; end: string; monthly?: ArtifactListItem; audit?: ArtifactListItem }>();
  for (const item of all) {
    const key = `${item.period_start}|${item.period_end}`;
    const row = periods.get(key) ?? { key, start: item.period_start, end: item.period_end };
    if (item.kind === "monthly_report") row.monthly ??= item; else row.audit ??= item;
    periods.set(key, row);
  }
  const history = [...periods.values()].sort((x, y) => y.end.localeCompare(x.end));
  const ready = all.filter((item) => item.status === "pending_review").length;
  const approved = all.filter((item) => item.status === "approved").length;

  // Biggest change first. Figures from sample data are never compared, so they are never a mover.
  const moved = (direction: "better" | "worse") => (report?.sections.flatMap((s) => s.metrics) ?? [])
    .filter((m) => m.direction === direction && !m.sample)
    .sort((a, b) => Math.abs(b.percentDelta ?? 0) - Math.abs(a.percentDelta ?? 0))
    .slice(0, 4);
  const open = issues?.summary.openIssues ?? 0;

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Reports</h1>
      <p>{all.length === 0 ? "The first report is prepared after the first month of checks."
        : `${ready ? `${plural(ready, "report is", "reports are")} ready to read` : "Every report has been read and approved"}${report ? `. The figures below cover ${period(report.period)}.` : "."}`}</p>
    </header>

    <section className="activity-tiles" aria-label="The latest reports in numbers">
      <div className="activity-tile"><div className="activity-tile-label">Figures that improved</div><div className="activity-tile-value">{report ? report.headline.improvedMetricsCount : "No data"}</div><div className="activity-tile-meta">{report ? `Of ${report.headline.totalMetricsTracked} tracked, ${period(report.period)}` : "Shown once a report is ready"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Figures that declined</div><div className="activity-tile-value">{report ? report.headline.declinedMetricsCount : "No data"}</div><div className="activity-tile-meta">{report ? `${report.headline.unchangedMetricsCount} did not change` : "Shown once a report is ready"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Open issues in the audit</div><div className="activity-tile-value">{issues ? open : "No data"}</div><div className="activity-tile-meta">{issues ? `${issues.summary.newInPeriod} new, ${issues.summary.resolvedIssues} resolved, ${period(issues.period)}` : "Shown once an audit is ready"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Ready to read</div><div className="activity-tile-value">{ready}</div><div className="activity-tile-meta">{plural(approved, "report")} approved so far</div></div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>Monthly report</h2>
        {latestMonthly ? <>
          <p className="activity-note">{report ? `${period(report.period)}, compared with ${period(report.previousPeriod)}.` : `Prepared ${shortDate(new Date(latestMonthly.generated_at).toISOString())}.`}</p>
          {report ? <>
            <Movers title="What improved most" metrics={moved("better")} tone="good" none="No figure improved in this period." />
            <Movers title="What declined most" metrics={moved("worse")} tone="bad" none="No figure declined in this period." />
            {report.headline.sampleMetricsCount ? <p className="activity-note">{plural(report.headline.sampleMetricsCount, "figure uses", "figures use")} sample data and {report.headline.sampleMetricsCount === 1 ? "is" : "are"} not compared.</p> : null}
          </> : null}
          <p><Link href={`/studio/${latestMonthly.id}`} className="findings-button">Read the full report</Link></p>
          {newestMonthly && newestMonthly.id !== latestMonthly.id ? <p className="activity-note">The report for {covers(newestMonthly)} is also available. <Link href={`/studio/${newestMonthly.id}`}>Read it</Link></p> : null}
        </> : <p className="finding-muted">No monthly report has been prepared yet.</p>}
      </section>

      <div>
        <section className="activity-panel">
          <h2>Audit report</h2>
          {latestAudit ? <>
            {issues ? <>
              <p className="activity-note">{period(issues.period)}.</p>
              <ul className="activity-areas queue-areas">
                {TIERS.map((tier) => <li key={tier}>
                  <span>{TIER_TEXT[tier].title}</span>
                  <span className="activity-area-bar"><span style={{ width: `${open ? ((issues.summary.openByTier[tier] ?? 0) / open) * 100 : 0}%` }} /></span>
                  <strong>{issues.summary.openByTier[tier] ?? 0}</strong>
                </li>)}
              </ul>
            </> : <p className="activity-note">Prepared {shortDate(new Date(latestAudit.generated_at).toISOString())}.</p>}
            <p><Link href={`/studio/${latestAudit.id}`} className="findings-button">Read the full audit</Link></p>
            {newestAudit && newestAudit.id !== latestAudit.id ? <p className="activity-note">The audit for {covers(newestAudit)} is also available. <Link href={`/studio/${newestAudit.id}`}>Read it</Link></p> : null}
          </> : <p className="finding-muted">No audit report has been prepared yet.</p>}
        </section>
      </div>
    </div>

    <h2 id="all" className="overview-section-title">Report history</h2>
    {history.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Report history">
      <table className="findings-table reports-history">
        <thead><tr><th scope="col">Period</th><th scope="col">Monthly report</th><th scope="col">Site audit</th></tr></thead>
        <tbody>{history.map((row) => <tr key={row.key}>
          <th scope="row">{periodLabel(row)}</th>
          {[row.monthly, row.audit].map((item, index) => <td key={index}>{item
            ? <><Link href={`/studio/${item.id}`}>Read it<span className="visually-hidden">: {index ? "site audit" : "monthly report"}, {periodLabel(row)}</span></Link> <ArtifactStatus status={item.status} kind={item.kind} /></>
            : <span className="finding-muted">Not prepared</span>}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <p className="finding-muted">No report has been prepared yet.</p>}
  </div>;
}
