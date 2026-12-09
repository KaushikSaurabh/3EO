import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { SEARCH_MODULES, type SearchModuleId } from "@/lib/search-navigation";
import { fetchSearchWorkspace } from "@/lib/search-workspace-data";
import { fetchFindingsList } from "@/lib/findings-data";
import { PAID_DATA_LIVE } from "@/lib/activity-data";
import { issueTitle } from "@/lib/finding-presentation";
import { shortDate } from "@/lib/report-view";
import { SearchNav } from "@/components/SearchNav";
import { Sparkline } from "@/components/Sparkline";

const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const day = (value: Date | string) => shortDate(new Date(value).toISOString());
const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
const FIRST_PAGE = 10;

// One layout for the three research pages: the figures first, one row per keyword, then what is watched,
// when it is checked, and what the check found.
export async function SearchWorkspacePage({ module: moduleId }: { module: SearchModuleId; searchParams?: Promise<unknown> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const module = SEARCH_MODULES[moduleId];
  const [workspace, found] = await Promise.all([
    fetchSearchWorkspace(db, tenant.id, { taskId: module.taskId, metricKeys: module.metrics }),
    fetchFindingsList(db, tenant.id, { status: "open", taskId: module.taskId }, 8, 0),
  ]);
  // The page lists its main figure; a second figure (positions on the competitor page) is not mixed into the same column.
  const rows = workspace.series.filter((s) => s.metric === module.metrics[0]);
  const show = (value: number) => (module.lowerIsBetter ? value.toFixed(1) : whole.format(value));
  const watched = module.watches === "keywords" ? workspace.keywords : workspace.competitors;
  const noun = module.watches === "keywords" ? "keyword" : "competitor";
  const latestDate = rows.map((r) => r.latest.date).sort().at(-1);
  const total = rows.reduce((sum, r) => sum + r.latest.value, 0);
  const top = rows[0];

  const change = (first: number, last: number) => {
    const delta = last - first;
    if (delta === 0) return <span className="finding-muted">No change</span>;
    const better = module.lowerIsBetter ? delta < 0 : delta > 0;
    return <span className={`activity-result ${better ? "activity-result-good" : "activity-result-bad"}`}>
      {module.lowerIsBetter ? `${Math.abs(delta).toFixed(1)} places ${better ? "higher" : "lower"}` : `${whole.format(Math.abs(delta))} ${delta > 0 ? "more" : "fewer"}`}
    </span>;
  };

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>{module.label}{PAID_DATA_LIVE ? null : <span className="report-chip report-chip-sample search-sample">Sample data</span>}</h1>
      <p>{module.description}{PAID_DATA_LIVE ? "" : " These figures are sample data, not real measurements, so do not act on them."}</p>
    </header>
    <SearchNav current={moduleId} />

    <section className="activity-tiles" aria-label="In numbers">
      <div className="activity-tile"><div className="activity-tile-label">{cap(noun)}s watched</div><div className="activity-tile-value">{watched.length}</div><div className="activity-tile-meta">{watched.length ? "Set in Brand settings" : `No ${noun}s set yet`}</div></div>
      {moduleId === "keywords"
        ? <div className="activity-tile"><div className="activity-tile-label">Searches a month, all keywords</div><div className="activity-tile-value">{rows.length ? whole.format(total) : "No data"}</div><div className="activity-tile-meta">{top ? `Most searched: ${top.name ?? "all"}` : "Shown after the first check"}</div></div>
        : moduleId === "ranks"
        ? <div className="activity-tile"><div className="activity-tile-label">On the first page of Google</div><div className="activity-tile-value">{rows.length ? rows.filter((r) => r.latest.value <= FIRST_PAGE).length : "No data"}</div><div className="activity-tile-meta">{rows.length ? `Of ${rows.length} with a position` : "Shown once a position is measured"}</div></div>
        : <div className="activity-tile"><div className="activity-tile-label">Sites compared</div><div className="activity-tile-value">{rows.length || "No data"}</div><div className="activity-tile-meta">{rows.length ? "With a measured share" : "Shown once a comparison is measured"}</div></div>}
      <div className="activity-tile"><div className="activity-tile-label">Last checked</div><div className="activity-tile-value finding-tile-word">{workspace.schedule?.lastRun ? day(workspace.schedule.lastRun) : "Not yet"}</div><div className="activity-tile-meta">{latestDate ? `Newest figures: ${shortDate(latestDate)}` : "No figures yet"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Next check</div><div className="activity-tile-value finding-tile-word">{workspace.schedule ? day(workspace.schedule.nextRun) : "Not scheduled"}</div><div className="activity-tile-meta">{workspace.schedule ? `Runs ${workspace.schedule.howOften}` : "This check is not switched on"}</div></div>
    </section>

    <h2 className="overview-section-title">{module.figure}, by {noun}</h2>
    {rows.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label={`${module.figure}, by ${noun}`}>
      <table className="findings-table search-rows">
        <thead><tr>
          <th scope="col">{cap(noun)}</th><th scope="col" className="report-num">{module.figure}</th><th scope="col">Since {shortDate(rows.map((r) => r.points[0]!.date).sort()[0]!)}</th><th scope="col">Trend</th>
          {moduleId === "keywords" ? <><th scope="col" className="report-num">Cost per click</th><th scope="col">Competition</th></> : null}
          <th scope="col">Newest figure</th>
        </tr></thead>
        <tbody>{rows.map((r) => <tr key={`${r.metric}-${r.name}`}>
          <th scope="row">{r.name ?? "Whole site"}</th>
          <td className="report-num">{show(r.latest.value)}</td>
          <td>{r.points.length > 1 ? change(r.points[0]!.value, r.latest.value) : <span className="finding-muted">One reading so far</span>}</td>
          <td><Sparkline values={r.points.map((p) => (module.lowerIsBetter ? -p.value : p.value))} color="var(--accent)" /></td>
          {moduleId === "keywords" ? <><td className="report-num">{r.latest.costPerClick === null ? <span className="finding-muted">No data</span> : r.latest.costPerClick.toFixed(2)}</td><td>{r.latest.competition ? cap(r.latest.competition) : <span className="finding-muted">No data</span>}</td></> : null}
          <td className="finding-date"><time dateTime={r.latest.date}>{shortDate(r.latest.date)}</time></td>
        </tr>)}</tbody>
      </table>
    </div> : <section className="activity-panel"><p className="finding-muted">{module.waiting}</p></section>}
    {moduleId === "keywords" && rows.length ? <p className="activity-note">Cost per click is shown as supplied, without a currency.</p> : null}

    <div className="activity-split">
      <section className="activity-panel">
        <h2>What this check found</h2>
        {found.items.length ? <ul className="overview-issues">
          {found.items.map((item) => <li key={item.id}>
            <span className={`activity-result ${item.severity === "info" ? "activity-result-info" : "activity-result-warn"}`}>{issueTitle(item.finding_type)}</span>
            <span className="overview-issue-count">{item.entity_url ?? "Whole site"} · last seen {day(item.last_seen_at)}</span>
            <Link href={`/findings/${item.id}`}>See it<span className="visually-hidden">: {issueTitle(item.finding_type)}</span></Link>
          </li>)}
        </ul> : <p className="finding-muted">Nothing is open from this check.</p>}
        {found.total > found.items.length ? <p className="activity-note"><Link href="/opportunities#all">See all {found.total} in the work queue</Link></p> : null}
      </section>
      <div>
        <section className="activity-panel">
          <h2>{cap(noun)}s watched</h2>
          {watched.length ? <ul className="search-watched">{watched.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="finding-muted">No {noun}s are set for this brand yet.</p>}
          <p className="activity-note"><Link href="/settings/brand">Brand settings</Link></p>
        </section>
      </div>
    </div>
  </div>;
}
