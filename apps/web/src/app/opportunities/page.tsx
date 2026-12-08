import Link from "next/link";
import { ISSUE_CATALOG } from "@3eo/tasks/src/audit-report/issue-catalog.js";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchWorkQueueSummary, type WorkQueueGroup } from "@/lib/findings-data";
import { issueTitle, webUrl } from "@/lib/finding-presentation";
import { NOT_ISSUES, checkFor } from "@/lib/activity-data";

export const dynamic = "force-dynamic";

const AREA_NAME: Record<string, string> = { SEO: "Search (SEO)", AEO: "Answers (AEO)", GEO: "AI presence (GEO)" };
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listHref = (type: string) => `/opportunities?findingType=${encodeURIComponent(type)}#all`;

function Pages({ group }: { group: WorkQueueGroup }) {
  if (!group.pages.length) return null;
  const more = group.count - group.pages.length;
  return <ul className="queue-pages">
    {group.pages.map((page) => <li key={page}>{webUrl(page) ? <a href={webUrl(page)!} target="_blank" rel="noopener noreferrer">{page}<span className="visually-hidden"> (opens in a new tab)</span></a> : page}</li>)}
    {more > 0 ? <li className="finding-muted">and {more} more</li> : null}
  </ul>;
}

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const tenant = await fetchPilotTenant(db);
  const base = { searchParams, route: "/opportunities", title: "Work queue" } as const;
  // No brand: the shared list page renders the no-access state and queries nothing.
  if (!tenant) return <FindingsListPage {...base} description="" />;

  const { groups, resolvedLast30Days } = await fetchWorkQueueSummary(db, tenant.id, NOT_ISSUES);
  const issues = groups.filter((g) => !g.idea);
  const ideas = groups.filter((g) => g.idea);
  const sum = (list: WorkQueueGroup[], pick: (g: WorkQueueGroup) => number) => list.reduce((total, g) => total + pick(g), 0);
  const open = sum(issues, (g) => g.count);
  const urgent = sum(issues, (g) => g.urgentCount);
  const fresh = sum(issues, (g) => g.newThisWeek);
  const areas = ["SEO", "AEO", "GEO"].map((area) => ({ area, n: sum(issues.filter((g) => g.area === area), (g) => g.count) }));
  const kinds = Array.from(new Map(groups.map((g) => [g.type, { value: g.type, label: issueTitle(g.type) }])).values());

  const summary = <>
    <section className="activity-tiles" aria-label="The queue in numbers">
      <div className="activity-tile"><div className="activity-tile-label">Open issues</div><div className="activity-tile-value">{open}</div><div className="activity-tile-meta">{count(issues.length, "kind")} of issue</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Urgent</div><div className="activity-tile-value">{urgent}</div><div className="activity-tile-meta">{urgent ? "Fix these before anything else" : "Nothing urgent is open"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">New this week</div><div className="activity-tile-value">{fresh}</div><div className="activity-tile-meta">First found in the last 7 days</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Resolved</div><div className="activity-tile-value">{resolvedLast30Days}</div><div className="activity-tile-meta">In the last 30 days</div></div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>What to fix, most urgent first</h2>
        {issues.length ? <ul className="overview-issues queue-groups">
          {issues.map((group) => {
            const info = ISSUE_CATALOG[group.type];
            const check = checkFor(group.taskId);
            return <li key={`${group.type}-${group.taskId}`}>
              <span className={`activity-result ${group.urgent ? "activity-result-bad" : "activity-result-warn"}`}><span className="visually-hidden">{group.urgent ? "Urgent: " : ""}</span>{issueTitle(group.type)}</span>
              <span className="overview-issue-count">{count(group.count, "place")}{group.area ? ` · ${group.area === "Cross" ? "All areas" : group.area}` : ""}{group.newThisWeek ? ` · ${group.newThisWeek} new this week` : ""}{group.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</span>
              <Link href={listHref(group.type)}>See {group.count === 1 ? "it" : `all ${group.count}`}<span className="visually-hidden">: {issueTitle(group.type)}</span></Link>
              {info ? <p>{info.why}</p> : null}
              <Pages group={group} />
              {info ? <details className="overview-issue-fix"><summary>How to fix it</summary><p>{info.fix}</p></details> : null}
              {check.href && check.href !== "/opportunities" ? <p><Link href={check.href}>Open {check.label}</Link></p> : null}
            </li>;
          })}
        </ul> : <p className="finding-muted">No open issues on the site.</p>}
      </section>

      <div>
        <section className="activity-panel">
          <h2>Open issues by area</h2>
          <ul className="activity-areas queue-areas">
            {areas.map((a) => <li key={a.area}>
              <span>{AREA_NAME[a.area]}</span>
              <span className="activity-area-bar"><span style={{ width: `${open ? (a.n / open) * 100 : 0}%` }} /></span>
              <strong>{a.n}</strong>
            </li>)}
          </ul>
        </section>
        <section className="activity-panel">
          <h2>Ideas to grow</h2>
          {ideas.length ? <ul className="activity-actions">
            {ideas.map((group) => <li key={`${group.type}-${group.taskId}`}>
              <div><strong>{issueTitle(group.type)}</strong><span>{count(group.count, "idea")} from {checkFor(group.taskId).label}{group.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</span></div>
              <Link href={listHref(group.type)} className="findings-button overview-button-quiet">See {group.count === 1 ? "it" : "them"}</Link>
            </li>)}
          </ul> : <p className="finding-muted">No new ideas right now.</p>}
        </section>
      </div>
    </div>

    <h2 id="all" className="overview-section-title">Everything in the queue</h2>
  </>;

  return <FindingsListPage
    {...base}
    tenant={tenant}
    description={`${open ? `${count(open, "open issue")}${urgent ? `, ${urgent} urgent` : ""}` : "No open issues"}${ideas.length ? `, and ${count(sum(ideas, (g) => g.count), "idea")} to grow` : ""}.${open ? " Each one says why it matters and how to fix it." : ""}`}
    navigation={summary}
    findingTypes={kinds}
    excludeTypes={NOT_ISSUES}
    foldList
    noun="item"
  />;
}
