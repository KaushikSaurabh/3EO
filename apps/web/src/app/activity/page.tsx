import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { canManageOrganization } from "@/lib/auth-data";
import { AREAS, buildActivity, fetchActivityRaw, type ActivityDay, type Area } from "@/lib/activity-data";

export const dynamic = "force-dynamic";

const SAMPLE = <span className="report-chip report-chip-sample">Sample data</span>;
const LATEST = 5;
// The same five steps for every brand, in plain words. No tools, no method.
const STEP_TEXT = [
  "Your site and its search presence are checked on a schedule.",
  "Anything new that holds the site back is flagged.",
  "Fixes, articles and reports are drafted for you.",
  "Nothing goes further until someone on your team reads it.",
  "Approved work is yours to put live.",
];
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const versus = (current: number, previous: number) => {
  const change = current - previous;
  return change === 0 ? "Same as the previous 30 days" : `${change > 0 ? "+" : "-"}${Math.abs(change)} vs the previous 30 days`;
};

// Checks per day, one colour: the areas' own colours are too close to tell apart side by side, so the
// split by area is given as labelled numbers under the chart. Each bar carries its figures as a tooltip.
function DailyChart({ days }: { days: ActivityDay[] }) {
  const peak = Math.max(1, ...days.map((d) => d.completed + d.failed));
  const busiest = days.reduce((best, d) => (d.completed > best.completed ? d : best), days[0]!);
  const anyFailed = days.some((d) => d.failed > 0);
  const scaleTop = Math.max(4, Math.ceil(peak / 4) * 4);
  const middle = days[Math.floor(days.length / 2)]!;
  return <figure className="activity-chart">
    <div className="activity-chart-plot">
      <div className="activity-chart-scale" aria-hidden="true"><span>{scaleTop}</span><span>{scaleTop / 2}</span><span>0</span></div>
      <div className="activity-bars" role="img" aria-label={`Checks completed per day over the last ${days.length} days. The busiest day was ${busiest.label} with ${busiest.completed}.`}>
        {days.map((d) => <div key={d.key} className="activity-bar" data-tip={`${d.label}: ${count(d.completed, "check")} completed${d.failed ? `, ${d.failed} could not complete` : ""}`}>
          {d.failed ? <span className="activity-bar-failed" style={{ height: `${(d.failed / scaleTop) * 100}%` }} /> : null}
          {d.completed ? <span className="activity-bar-done" style={{ height: `${(d.completed / scaleTop) * 100}%` }} /> : null}
        </div>)}
      </div>
    </div>
    <div className="activity-chart-axis"><span>{days[0]!.label}</span><span>{middle.label}</span><span>{days[days.length - 1]!.label}</span></div>
    {anyFailed ? <figcaption className="activity-note"><span className="activity-key-failed" aria-hidden="true" /> A check could not complete that day.</figcaption> : null}
  </figure>;
}

export default async function ActivityPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand to show</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const now = new Date();
  const raw = await fetchActivityRaw(db, tenant.id, now);
  if (!raw) return <div><h1>Brand not found</h1><p className="finding-muted">This brand no longer exists.</p></div>;

  const query = (await searchParams) ?? {};
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const area = AREAS.find((a) => a === one(query.area)) as Area | undefined;
  const requestedPage = Number(one(query.page));
  const manager = canManageOrganization(tenant.role);
  const view = buildActivity(raw, { now, area, manager, page: Number.isSafeInteger(requestedPage) ? requestedPage : 1 });
  // The page opens on the latest few results; the full list is one click away.
  const showAll = one(query.all) === "1" || !!area || view.page > 1;
  const href = (nextArea: Area | undefined, page = 1) => {
    const params = new URLSearchParams({ all: "1" });
    if (nextArea) params.set("area", nextArea);
    if (page > 1) params.set("page", String(page));
    return `/activity?${params}#results`;
  };
  const { totals, previous, waiting } = view;
  const toReview = waiting.drafts + waiting.reports;
  const rows = showAll ? view.rows : view.rows.slice(0, LATEST);
  const steps = [
    { n: totals.completed, label: "Checks completed", when: "last 30 days" },
    { n: totals.newIssues, label: "New issues found", when: "last 30 days" },
    { n: totals.prepared, label: "Drafts and reports prepared", when: "last 30 days" },
    { n: toReview, label: "Waiting for your review", when: "now" },
    { n: totals.approved, label: "Approved by your team", when: "last 30 days" },
  ];

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Activity</h1>
      {view.hasAnyRun && !view.suspended ? <p className={`activity-status${view.problems.length ? " activity-status-attention" : ""}`}>
        <span aria-hidden="true" />{view.problems.length ? `${count(view.problems.length, "check needs", "checks need")} attention` : "All checks are running on schedule"}
      </p> : null}
      <p>
        {view.suspended ? "Checks are paused for this brand."
          : !view.hasAnyRun ? (view.summary.nextCheck ? `No checks have run yet. The first checks are scheduled for ${view.summary.nextCheck}.` : "No checks have run yet.")
          : "The work done for this brand in the last 30 days, what it produced and what is next."}
        {" "}Dates are in {view.timezone === "UTC" ? "UTC" : `${view.timezone} time`}.
      </p>
    </header>

    {view.hasAnyRun ? <>
      <section className="activity-tiles" aria-label="Last 30 days">
        <div className="activity-tile">
          <div className="activity-tile-label">Checks completed</div>
          <div className="activity-tile-value">{totals.completed}</div>
          <div className="activity-tile-change">{versus(totals.completed, previous.completed)}</div>
          <div className="activity-tile-meta">{totals.failed ? `${totals.failed} could not complete` : "Every check completed"}</div>
        </div>
        <div className="activity-tile">
          <div className="activity-tile-label">New issues found</div>
          <div className="activity-tile-value">{totals.newIssues}</div>
          <div className="activity-tile-change">{versus(totals.newIssues, previous.newIssues)}</div>
          <div className="activity-tile-meta">{count(totals.resolvedIssues, "issue")} resolved</div>
        </div>
        <div className="activity-tile">
          <div className="activity-tile-label">Drafts and reports prepared</div>
          <div className="activity-tile-value">{totals.prepared}</div>
          <div className="activity-tile-change">{versus(totals.prepared, previous.prepared)}</div>
          <div className="activity-tile-meta">{totals.approved} approved by your team</div>
        </div>
        <div className="activity-tile">
          <div className="activity-tile-label">Waiting for your review</div>
          <div className="activity-tile-value">{toReview}</div>
          <div className="activity-tile-change">{toReview ? `${count(waiting.drafts, "draft")}, ${count(waiting.reports, "report")}` : "Nothing is waiting"}</div>
          <div className="activity-tile-meta">{toReview ? <Link href="/studio?status=pending_review">Review now →</Link> : "You are up to date"}</div>
        </div>
      </section>

      <div className="activity-split">
        <section className="activity-panel">
          <h2>Checks per day</h2>
          <DailyChart days={view.days} />
        </section>

        <div>
        <section className="activity-panel">
          <h2>Needs you</h2>
          {waiting.drafts + waiting.reports + waiting.openIssues + view.problems.length === 0 ? <p className="finding-muted">Nothing needs you right now.</p> : <ul className="activity-actions">
            {view.problems.map((problem) => <li key={problem.key} className="activity-action-problem">
              <div><strong>{problem.check}</strong><span>{problem.meaning}</span></div>
            </li>)}
            {waiting.drafts ? <li>
              <div><strong>{count(waiting.drafts, "draft")}</strong><span>ready for your review</span></div>
              <Link href="/studio?status=pending_review" className="findings-button">Review drafts</Link>
            </li> : null}
            {waiting.reports ? <li>
              <div><strong>{count(waiting.reports, "report")}</strong><span>ready to read and approve</span></div>
              <Link href="/reports" className="findings-button">Open reports</Link>
            </li> : null}
            {waiting.openIssues ? <li>
              <div><strong>{count(waiting.openIssues, "open issue")}</strong><span>on your site to fix</span></div>
              <Link href="/opportunities" className="findings-button">Open work queue</Link>
            </li> : null}
          </ul>}
        </section>
        <section className="activity-panel">
          <h2>Where the work went</h2>
          <ul className="activity-areas" aria-label="Checks completed by area">
            {view.byArea.map((a) => <li key={a.area}>
              <span>{a.area}</span>
              <span className="activity-area-bar"><span style={{ width: `${Math.max(1, (a.completed / Math.max(1, totals.completed)) * 100)}%` }} /></span>
              <strong>{a.completed}</strong>
            </li>)}
          </ul>
        </section>
        </div>
      </div>

      <section className="activity-panel">
        <h2>How the work moves</h2>
        <ol className="activity-steps">
          {steps.map((step, index) => <li key={step.label}>
            <div className="activity-step-marker" aria-hidden="true">{index + 1}</div>
            <div className="activity-step-label">{step.label}</div>
            <div className="activity-tile-value">{step.n}</div>
            <div className="activity-tile-meta">{step.when}</div>
            <p>{STEP_TEXT[index]}</p>
          </li>)}
        </ol>
      </section>

      <section className="activity-panel" id="results">
        <h2>{showAll ? "Results, last 30 days" : "Latest results"}</h2>
        {showAll ? <nav className="technical-nav" aria-label="Filter results by area">
          <Link href={href(undefined)} aria-current={!area ? "page" : undefined}>All</Link>
          {AREAS.map((a) => <Link key={a} href={href(a)} aria-current={area === a ? "page" : undefined}>{a}</Link>)}
        </nav> : null}
        {rows.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Results">
          <table className="findings-table">
            <thead><tr><th scope="col">Date</th><th scope="col">Check</th><th scope="col">Area</th><th scope="col">Result</th><th scope="col"><span className="visually-hidden">Link</span></th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.key}>
              <td className="activity-date">{row.date}</td>
              <td className="activity-check">{row.check}</td>
              <td>{row.area}</td>
              <td><span className={`activity-result activity-result-${row.tone}`}>{row.result}</span>{row.sample ? SAMPLE : null}</td>
              <td>{row.href && row.linkLabel ? <Link href={row.href}>{row.linkLabel}<span className="visually-hidden">: {row.check}, {row.date}</span></Link> : null}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="finding-muted">Nothing new in the last 30 days{area ? ` for ${area}` : ""}.</p>}
        <p className="activity-note">
          {view.routineCount > 0 ? `${count(view.routineCount, "routine check")} ran in the last 30 days with nothing new to report.` : "This list covers the last 30 days."}
          {!showAll && view.totalRows > LATEST ? <> <Link href={href(undefined)}>Show all {view.totalRows} results</Link></> : null}
        </p>
        {showAll && view.pages > 1 ? <nav className="findings-pagination" aria-label="Results pages">
          <span>Page {view.page} of {view.pages}</span>
          <div>
            {view.page > 1 ? <Link href={href(area, view.page - 1)}>← Previous</Link> : null}
            {view.page < view.pages ? <Link href={href(area, view.page + 1)}>Next →</Link> : null}
          </div>
        </nav> : null}
      </section>
    </> : null}

    {view.suspended ? null : <section className="activity-panel">
      <h2>Coming up</h2>
      {view.upcoming.length ? <>
        <ol className="activity-week" aria-label="Checks scheduled over the next 7 days">
          {view.week.map((d, index) => <li key={d.label} className={index === 0 ? "activity-week-today" : undefined}>
            <div className="activity-tile-meta">{index === 0 ? "Today" : d.weekday}</div>
            <div className="activity-tile-value">{d.count}</div>
            <div className="activity-tile-meta">{d.label}</div>
            {d.notable.length ? <div className="activity-week-notable">{d.notable.slice(0, 2).join(", ")}{d.notable.length > 2 ? ` and ${d.notable.length - 2} more` : ""}</div> : null}
          </li>)}
        </ol>
        <p className="activity-note">Number of checks scheduled each day, with the weekly and monthly ones named. On the schedule: {view.cadences.map((c) => `${c.count} ${c.howOften.toLowerCase()}`).join(", ")}.</p>
        <details className="finding-nested">
          <summary>Show the full schedule ({view.upcoming.length} checks)</summary>
          <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Full schedule" style={{ marginTop: 12 }}>
            <table className="findings-table">
              <thead><tr><th scope="col">Check</th><th scope="col">Area</th><th scope="col">How often</th><th scope="col">Next</th></tr></thead>
              <tbody>{view.upcoming.map((item) => <tr key={item.key}>
                <td className="activity-check">{item.check}</td><td>{item.area}</td><td>{item.howOften}</td><td className="activity-date">{item.next}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </> : <p className="finding-muted">No checks are scheduled for this brand.{manager ? <> <Link href="/settings/brand">Open Brand settings</Link></> : null}</p>}
    </section>}

    {view.paid ? <section className="activity-panel activity-paid">
      <h2>Paid checks this month{view.paid.sample ? SAMPLE : null}</h2>
      <div className="activity-meter" role="img" aria-label={`${view.paid.used} of ${view.paid.allowance} paid checks used this month`}>
        <span style={{ width: `${Math.min(100, view.paid.allowance ? (view.paid.used / view.paid.allowance) * 100 : 0)}%` }} />
      </div>
      <p className="activity-note"><strong>{view.paid.used} of {view.paid.allowance}</strong> used. The count starts again on the first of the month.</p>
    </section> : null}
  </div>;
}
