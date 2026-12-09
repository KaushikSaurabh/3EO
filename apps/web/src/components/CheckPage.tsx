import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchWorkQueueSummary, type WorkQueueGroup } from "@/lib/findings-data";
import { fetchArtifactsList, fetchArtifactsStatusBreakdown } from "@/lib/artifacts-data";
import { fetchCheckSchedule } from "@/lib/check-page-data";
import { NOT_ISSUES } from "@/lib/activity-data";
import { STUDIO_REVIEW_NOTICE, studioPageHref } from "@/lib/artifact-presentation";
import { fieldLabel, issueTitle } from "@/lib/finding-presentation";
import { periodLabel, shortDate } from "@/lib/report-view";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { IssueGroups } from "@/components/IssueGroups";
import { ArtifactTable } from "@/components/ArtifactTable";

const day = (value: Date | string) => shortDate(new Date(value).toISOString());
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// "October 2026" for a whole month, one date for a single day, otherwise the two dates.
const period = (start: string, end: string) => (start === end ? shortDate(start) : periodLabel({ start, end }));
const NO_BRAND = <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

export interface DraftLink { kind: string; label: string; href: string }

/**
 * The page of one check that finds things on the site: the figures first, then what to fix with why and how,
 * when it last ran and runs next, any drafts prepared from it, and the full list behind one line.
 */
export async function IssueCheckPage({ title, description, navigation, route, searchParams, taskId, drafts = [], links = [], findingTypes, onlyType, results = false }: {
  title: string; description: string; navigation: ReactNode; route: string; searchParams: Promise<FindingsSearchParams>;
  taskId: string;
  /** Kinds of draft prepared from this check's results, each with the page that lists them. */
  drafts?: DraftLink[];
  links?: Array<{ href: string; label: string }>;
  findingTypes?: readonly { value: string; label: string }[];
  /** Show only this kind (a view of the same check). */
  onlyType?: string;
  /** This check reports things to know, not faults: call them results and list them all together. */
  results?: boolean;
}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return NO_BRAND;

  const [summary, schedule, prepared] = await Promise.all([
    fetchWorkQueueSummary(db, tenant.id, NOT_ISSUES, [taskId]),
    fetchCheckSchedule(db, tenant.id, [taskId]),
    Promise.all(drafts.map(async (draft) => ({ ...draft, status: await fetchArtifactsStatusBreakdown(db, tenant.id, { kind: draft.kind }) }))),
  ]);
  const groups = onlyType ? summary.groups.filter((g) => g.type === onlyType) : summary.groups;
  const issues = results ? [] : groups.filter((g) => !g.idea);
  const notes = results ? groups : groups.filter((g) => g.idea);
  const sum = (list: WorkQueueGroup[], pick: (g: WorkQueueGroup) => number) => list.reduce((total, g) => total + pick(g), 0);
  const open = sum(issues, (g) => g.count), urgent = sum(issues, (g) => g.urgentCount), found = sum(notes, (g) => g.count);
  const titleFor = (type: string) => findingTypes?.find((t) => t.value === type)?.label ?? issueTitle(type);
  const listHref = (type: string) => `${route}?status=open${findingTypes ? `&findingType=${encodeURIComponent(type)}` : ""}#all`;
  const ran = schedule?.lastRun ?? null;

  const body = <>
    {navigation}
    <section className="activity-tiles" aria-label="This check in numbers">
      {results
        ? <div className="activity-tile"><div className="activity-tile-label">Results found</div><div className="activity-tile-value">{found}</div><div className="activity-tile-meta">{found ? count(notes.length, "kind") : ran ? "Nothing found so far" : "Shown after the first check"}</div></div>
        : <div className="activity-tile"><div className="activity-tile-label">Open issues</div><div className="activity-tile-value">{open}</div><div className="activity-tile-meta">{open ? `${count(issues.length, "kind")} of issue` : ran ? "Everything checked is passing" : "Shown after the first check"}</div></div>}
      {results
        ? <div className="activity-tile"><div className="activity-tile-label">New this week</div><div className="activity-tile-value">{sum(notes, (g) => g.newThisWeek)}</div><div className="activity-tile-meta">First seen in the last 7 days</div></div>
        : <div className="activity-tile"><div className="activity-tile-label">Urgent</div><div className="activity-tile-value">{urgent}</div><div className="activity-tile-meta">{urgent ? "Fix these before anything else" : "Nothing urgent is open"}</div></div>}
      <div className="activity-tile"><div className="activity-tile-label">Resolved</div><div className="activity-tile-value">{summary.resolvedLast30Days}</div><div className="activity-tile-meta">In the last 30 days</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Last checked</div><div className="activity-tile-value finding-tile-word">{ran ? day(ran) : "Not yet"}</div><div className="activity-tile-meta">{schedule ? `Next check ${day(schedule.nextRun)}, runs ${schedule.howOften}` : "This check is not switched on"}</div></div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>{results ? "What was found" : "What to fix"}</h2>
        {issues.length ? <IssueGroups groups={issues} listHref={listHref} titleFor={titleFor} linkToCheck={false} />
          : results ? null
          : <p className="check-clear"><span className="activity-result activity-result-good">{ran ? "No open issues" : "Not checked yet"}</span> {ran ? `Everything this check looks at passed on ${day(ran)}.` : schedule ? `The first check runs on ${day(schedule.nextRun)}.` : "This check is not switched on for this brand."}</p>}
        {notes.length ? <>
          {results ? null : <h3 className="reports-movers-title">Worth knowing</h3>}
          <IssueGroups groups={notes} listHref={listHref} titleFor={titleFor} linkToCheck={false} />
        </> : results ? <p className="finding-muted">{ran ? `Nothing has been found yet. Last checked ${day(ran)}.` : schedule ? `The first check runs on ${day(schedule.nextRun)}.` : "This check is not switched on for this brand."}</p> : null}
      </section>
      <div>
        {prepared.map((draft) => {
          const of = (status: string) => draft.status.find((row) => row.status === status)?.count ?? 0;
          const ready = of("pending_review");
          return <section className="activity-panel" key={draft.kind}>
            <h2>{draft.label}</h2>
            <div className="overview-allowance">
              <div><strong>{ready}</strong><span>ready for your review{of("approved") ? `, ${of("approved")} approved` : ""}</span></div>
              <Link href={draft.href} className={`findings-button${ready ? "" : " overview-button-quiet"}`}>{ready ? "Review them" : "Open"}</Link>
            </div>
          </section>;
        })}
        {links.length ? <section className="activity-panel">
          <h2>Related</h2>
          <ul className="check-links">{links.map((link) => <li key={link.href}><Link href={link.href}>{link.label}</Link></li>)}</ul>
        </section> : null}
      </div>
    </div>

    <h2 id="all" className="overview-section-title">Every result</h2>
  </>;

  return <FindingsListPage tenant={tenant} searchParams={searchParams} route={route} title={title} description={description} taskId={taskId}
    navigation={body} findingTypes={findingTypes} defaultStatus="all" foldList noun="result" />;
}

/**
 * The page of one kind of draft: how many wait for review, the next ones to open, the checks whose results
 * they answer, and every draft behind one line.
 */
export async function DraftCheckPage({ title, description, navigation, kind, audits = [] }: {
  title: string; description: string; navigation: ReactNode; kind: string;
  /** The checks whose results these drafts answer. */
  audits?: Array<{ label: string; href: string; taskId: string }>;
}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return NO_BRAND;
  const [list, breakdown, behind] = await Promise.all([
    fetchArtifactsList(db, tenant.id, { kind }, 50, 0),
    fetchArtifactsStatusBreakdown(db, tenant.id, { kind }),
    Promise.all(audits.map(async (audit) => ({ ...audit, open: (await fetchWorkQueueSummary(db, tenant.id, NOT_ISSUES, [audit.taskId])).groups.filter((g) => !g.idea).reduce((n, g) => n + g.count, 0) }))),
  ]);
  const of = (status: string) => breakdown.find((row) => row.status === status)?.count ?? 0;
  const ready = list.items.filter((item) => item.status === "pending_review");
  const newest = list.items[0];
  const name = fieldLabel(kind).toLowerCase();

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
    {navigation}

    <section className="activity-tiles" aria-label="These drafts in numbers">
      <div className="activity-tile"><div className="activity-tile-label">Ready for your review</div><div className="activity-tile-value">{of("pending_review")}</div><div className="activity-tile-meta">{of("pending_review") ? "Open one to read it and approve it" : "You are up to date"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Approved</div><div className="activity-tile-value">{of("approved")}</div><div className="activity-tile-meta">Read and approved so far</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Did not pass checks</div><div className="activity-tile-value">{of("lint_failed")}</div><div className="activity-tile-meta">Held back, so they cannot be approved</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Last prepared</div><div className="activity-tile-value finding-tile-word">{newest ? day(newest.generated_at) : "Not yet"}</div><div className="activity-tile-meta">{list.total ? `${count(list.total, "draft")} in all` : "Prepared after the checks find something"}</div></div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>Review next</h2>
        {ready.length ? <ul className="activity-actions">
          {ready.slice(0, 5).map((item) => <li key={item.id}>
            <div><strong>{period(item.period_start, item.period_end)}</strong><span>prepared {day(item.generated_at)}</span></div>
            <Link href={`/studio/${item.id}`} className="findings-button">Open it<span className="visually-hidden">: {name}, {period(item.period_start, item.period_end)}</span></Link>
          </li>)}
        </ul> : <p className="finding-muted">{list.total ? "Nothing is waiting for your review." : "No draft has been prepared yet."}</p>}
        {ready.length > 5 ? <p className="activity-note">And {ready.length - 5} more in the full list below.</p> : null}
        <p className="activity-note">{STUDIO_REVIEW_NOTICE}</p>
      </section>
      <div>
        {behind.length ? <section className="activity-panel">
          <h2>What these drafts answer</h2>
          <ul className="activity-actions">
            {behind.map((audit) => <li key={audit.href}>
              <div><strong>{audit.label}</strong><span>{audit.open ? count(audit.open, "open issue") : "no open issues"}</span></div>
              <Link href={audit.href} className="findings-button overview-button-quiet">Open<span className="visually-hidden"> {audit.label}</span></Link>
            </li>)}
          </ul>
        </section> : null}
      </div>
    </div>

    <h2 id="all" className="overview-section-title">Every draft</h2>
    {list.items.length ? <details className="queue-list">
      <summary>Show all {list.items.length}</summary>
      <ArtifactTable items={list.items} />
      <p className="activity-note"><Link href={studioPageHref({ kind }, 1)}>See these in Content studio</Link></p>
    </details> : <p className="finding-muted">No draft has been prepared yet.</p>}
  </div>;
}
