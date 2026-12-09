import Link from "next/link";
import { ISSUE_CATALOG } from "@3eo/tasks/src/audit-report/issue-catalog.js";
import type { WorkQueueGroup } from "@/lib/findings-data";
import { issueTitle, webUrl } from "@/lib/finding-presentation";
import { checkFor } from "@/lib/activity-data";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Pages({ group }: { group: WorkQueueGroup }) {
  if (!group.pages.length) return null;
  const more = group.count - group.pages.length;
  return <ul className="queue-pages">
    {group.pages.map((page) => <li key={page}>{webUrl(page) ? <a href={webUrl(page)!} target="_blank" rel="noopener noreferrer">{page}<span className="visually-hidden"> (opens in a new tab)</span></a> : page}</li>)}
    {more > 0 ? <li className="finding-muted">and {more} more</li> : null}
  </ul>;
}

// What was found, one entry per kind: what it is, how many places, why it matters, where, and how to fix it.
// Used by the Work queue (every check) and by each check's own page.
export function IssueGroups({ groups, listHref, titleFor = issueTitle, linkToCheck = true }: {
  groups: WorkQueueGroup[];
  /** Where "See all" goes for a kind. */
  listHref: (type: string) => string;
  titleFor?: (type: string) => string;
  /** The Work queue links each entry to its check's page; a check's own page does not link to itself. */
  linkToCheck?: boolean;
}) {
  return <ul className="overview-issues queue-groups">
    {groups.map((group) => {
      const info = ISSUE_CATALOG[group.type];
      const check = checkFor(group.taskId);
      const title = titleFor(group.type);
      return <li key={`${group.type}-${group.taskId}`}>
        <span className={`activity-result ${group.idea ? "activity-result-info" : group.urgent ? "activity-result-bad" : "activity-result-warn"}`}><span className="visually-hidden">{group.urgent ? "Urgent: " : ""}</span>{title}</span>
        <span className="overview-issue-count">{count(group.count, "place")}{linkToCheck && group.area ? ` · ${group.area === "Cross" ? "All areas" : group.area}` : ""}{group.newThisWeek ? ` · ${group.newThisWeek} new this week` : ""}{group.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</span>
        <Link href={listHref(group.type)}>See {group.count === 1 ? "it" : `all ${group.count}`}<span className="visually-hidden">: {title}</span></Link>
        {info ? <p>{info.why}</p> : null}
        <Pages group={group} />
        {info ? <details className="overview-issue-fix"><summary>How to fix it</summary><p>{info.fix}</p></details> : null}
        {linkToCheck && check.href && check.href !== "/opportunities" ? <p><Link href={check.href}>Open {check.label}</Link></p> : null}
      </li>;
    })}
  </ul>;
}
