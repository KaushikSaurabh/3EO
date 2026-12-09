import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactsList, type ArtifactListItem } from "@/lib/artifacts-data";
import { calendarMonth, fetchLiveReport, reportPeriod, type Period } from "@/lib/live-report";
import { ArtifactStatus } from "@/components/ArtifactStatus";
import { MonthlyReportView } from "@/components/MonthlyReportView";
import { AuditReportView } from "@/components/AuditReportView";
import { PrintButton } from "@/components/PrintButton";
import { TrendCard } from "@/components/TrendCard";
import { TIER_TEXT, describeChange, formatValue, periodLabel, plural, type ReportMetric, type Tier } from "@/lib/report-view";

export const dynamic = "force-dynamic";

const TIERS: Tier[] = ["attention", "worth", "info"];
const MONTHS_OFFERED = 4;
const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const hrefFor = (p: Period) => `/reports?from=${p.start}&to=${p.end}`;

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

export default async function ReportsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const query = (await searchParams) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const period = reportPeriod({ from: one(query.from), to: one(query.to) }, today);

  // ponytail: the 50 newest saved reports of each kind cover the record at one a month.
  const [report, monthly, audit] = await Promise.all([
    fetchLiveReport(db, tenant.id, period),
    fetchArtifactsList(db, tenant.id, { kind: "monthly_report" }, 50, 0),
    fetchArtifactsList(db, tenant.id, { kind: "audit_report" }, 50, 0),
  ]);
  const { monthly: figures, audit: issues, work } = report;
  const h = figures.headline;
  const open = issues.summary.openIssues;

  const choices: Array<{ label: string; period: Period }> = [
    ...Array.from({ length: MONTHS_OFFERED }, (_, i) => calendarMonth(today, i + 1)).map((p) => ({ label: periodLabel(p), period: p })),
    { label: "This month so far", period: { start: `${todayIso.slice(0, 7)}-01`, end: todayIso } },
    { label: "Last 28 days", period: { start: new Date(today.getTime() - 27 * 86_400_000).toISOString().slice(0, 10), end: todayIso } },
  ];
  const chosen = (p: Period) => p.start === period.start && p.end === period.end;

  // The period's own figure for a chart's heading, so the card and the table below never disagree.
  const total = (key: string, dimension?: string) => {
    const m = figures.sections.flatMap((s) => s.metrics).find((x) => x.key === key && (!dimension || x.dimension?.toLowerCase() === dimension));
    return m && m.current !== null ? <>{formatValue(m.unit, m.current)}<span>in this period</span></> : undefined;
  };

  // Biggest change first. Figures from sample data are never compared, so they are never a mover.
  const moved = (direction: "better" | "worse") => figures.sections.flatMap((s) => s.metrics)
    .filter((m) => m.direction === direction && !m.sample)
    .sort((a, b) => Math.abs(b.percentDelta ?? 0) - Math.abs(a.percentDelta ?? 0))
    .slice(0, 4);

  // The saved monthly reports, one row per period, newest period first. Each list arrives newest-prepared
  // first, so the first report found for a period is the current one.
  const periods = new Map<string, { key: string; start: string; end: string; monthly?: ArtifactListItem; audit?: ArtifactListItem }>();
  for (const item of [...monthly.items, ...audit.items]) {
    const key = `${item.period_start}|${item.period_end}`;
    const row = periods.get(key) ?? { key, start: item.period_start, end: item.period_end };
    if (item.kind === "monthly_report") row.monthly ??= item; else row.audit ??= item;
    periods.set(key, row);
  }
  const history = [...periods.values()].sort((x, y) => y.end.localeCompare(x.end));

  return <div className="findings-page activity-page reports-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Report for {periodLabel(period)}</h1>
      <p>Everything the service measured, found and did in this period, compared with {periodLabel(figures.previousPeriod)}.</p>
    </header>

    <nav className="studio-views print-hide" aria-label="Report period">
      {choices.map((c) => <Link key={c.label} href={hrefFor(c.period)} aria-current={chosen(c.period) ? "page" : undefined}>{c.label}</Link>)}
    </nav>
    <div className="reports-controls print-hide">
      <form action="/reports" method="get" className="reports-dates">
        <label>From<input type="date" name="from" defaultValue={period.start} max={todayIso} required /></label>
        <label>To<input type="date" name="to" defaultValue={period.end} max={todayIso} required /></label>
        <button type="submit" className="findings-button">Show these dates</button>
      </form>
      <div className="reports-export">
        <PrintButton />
        <a href={`/reports/export?from=${period.start}&to=${period.end}`} className="findings-button overview-button-quiet" download>Download as a spreadsheet</a>
      </div>
    </div>

    <section className="activity-tiles" aria-label="The period in numbers">
      <div className="activity-tile"><div className="activity-tile-label">Figures that improved</div><div className="activity-tile-value">{h.improvedMetricsCount}</div><div className="activity-tile-meta">Of {h.totalMetricsTracked} tracked</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Figures that declined</div><div className="activity-tile-value">{h.declinedMetricsCount}</div><div className="activity-tile-meta">{h.unchangedMetricsCount} did not change</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Open issues at the end</div><div className="activity-tile-value">{open}</div><div className="activity-tile-meta">{work.newIssues} found, {work.resolved} resolved in the period</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Checks completed</div><div className="activity-tile-value">{work.checks}</div><div className="activity-tile-meta">{plural(work.prepared, "draft or report", "drafts and reports")} prepared</div></div>
    </section>

    <section aria-label="Day by day">
      <h2 className="overview-section-title">Day by day</h2>
      <div className="overview-charts">
        <TrendCard href="/search-analytics" section="Search analytics" label="Times shown in Google" points={report.charts.impressions} show={(v) => whole.format(v)} empty="Fewer than two days of data in this period." value={total("gsc_impressions")} />
        <TrendCard href="/search-analytics" section="Search analytics" label="Clicks from Google" points={report.charts.clicks} show={(v) => whole.format(v)} empty="Fewer than two days of data in this period." value={total("gsc_clicks")} />
        <TrendCard href="/search-analytics" section="Search analytics" label="Average position in Google" points={report.charts.position} show={(v) => v.toFixed(1)} lowerIsBetter empty="Fewer than two days of data in this period." value={total("gsc_position")} note="1 is the top result, so a rising line is an improvement." />
        <TrendCard href="/search-analytics" section="Search analytics" label="Share of views that became clicks" points={report.charts.clickRate} show={(v) => `${(v * 100).toFixed(1)}%`} empty="Fewer than two days of data in this period." value={total("gsc_ctr")} />
        <TrendCard href="/ga4-analytics" section="GA4 analytics" label="Visits to the site" points={report.charts.visits} show={(v) => whole.format(v)} empty="Fewer than two readings in this period." value={total("ga4_sessions")} />
        <TrendCard href="/technical/core-web-vitals" section="Core Web Vitals" label="Page speed on phones, out of 100" points={report.charts.phoneSpeed} show={(v) => whole.format(v)} empty="Fewer than two tests in this period." value={total("psi_performance_score", "mobile")} />
      </div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>What changed most</h2>
        <Movers title="Improved" metrics={moved("better")} tone="good" none="No figure improved in this period." />
        <Movers title="Declined" metrics={moved("worse")} tone="bad" none="No figure declined in this period." />
        {h.sampleMetricsCount ? <p className="activity-note">{plural(h.sampleMetricsCount, "figure uses", "figures use")} sample data and {h.sampleMetricsCount === 1 ? "is" : "are"} not compared.</p> : null}
      </section>
      <div>
        <section className="activity-panel">
          <h2>Open issues by priority</h2>
          <ul className="activity-areas queue-areas">
            {TIERS.map((tier) => <li key={tier}>
              <span>{TIER_TEXT[tier].title}</span>
              <span className="activity-area-bar"><span style={{ width: `${open ? ((issues.summary.openByTier[tier] ?? 0) / open) * 100 : 0}%` }} /></span>
              <strong>{issues.summary.openByTier[tier] ?? 0}</strong>
            </li>)}
          </ul>
          <p className="activity-note"><a href="#issues">See every issue</a></p>
        </section>
      </div>
    </div>

    <h2 className="overview-section-title">Every figure, by area</h2>
    <MonthlyReportView report={figures} embedded />

    <h2 className="overview-section-title">Work done, by function</h2>
    {report.functions.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Work done, by function">
      <table className="findings-table reports-history">
        <thead><tr><th scope="col">Function</th><th scope="col">Area</th><th scope="col" className="report-num">Checks completed</th><th scope="col" className="report-num">New issues found</th><th scope="col" className="report-num">Drafts and reports prepared</th></tr></thead>
        <tbody>{report.functions.map((f) => <tr key={f.label}>
          <th scope="row">{f.href ? <Link href={f.href}>{f.label}</Link> : f.label}</th>
          <td>{f.area}</td><td className="report-num">{f.checks}</td><td className="report-num">{f.newIssues}</td><td className="report-num">{f.prepared}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="finding-muted">No checks ran in this period.</p>}

    <h2 id="issues" className="overview-section-title">Issues on the site</h2>
    <AuditReportView report={issues} embedded />

    <h2 id="all" className="overview-section-title print-hide">Monthly reports on record</h2>
    {history.length ? <div className="findings-table-wrap print-hide" tabIndex={0} role="region" aria-label="Monthly reports on record">
      <table className="findings-table reports-history">
        <thead><tr><th scope="col">Period</th><th scope="col">Monthly report</th><th scope="col">Site audit</th></tr></thead>
        <tbody>{history.map((row) => <tr key={row.key}>
          <th scope="row">{periodLabel(row)}</th>
          {[row.monthly, row.audit].map((item, index) => <td key={index}>{item
            ? <><Link href={`/studio/${item.id}`}>Read it<span className="visually-hidden">: {index ? "site audit" : "monthly report"}, {periodLabel(row)}</span></Link> <ArtifactStatus status={item.status} kind={item.kind} /></>
            : <span className="finding-muted">Not prepared</span>}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <p className="finding-muted print-hide">No monthly report has been saved yet.</p>}
  </div>;
}
