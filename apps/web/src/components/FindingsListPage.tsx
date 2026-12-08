import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchFindingsList } from "@/lib/findings-data";
import { findingListQuery, type FindingsSearchParams } from "@/lib/finding-list-query";
import { SEVERITY_COLOR, issueTitle, timestamp, webUrl } from "@/lib/finding-presentation";
import { checkFor } from "@/lib/activity-data";
import { SeverityLabel } from "@/components/SeverityLabel";

export type { FindingsSearchParams } from "@/lib/finding-list-query";
const PAGE_SIZE = 50;

export async function FindingsListPage({ searchParams, route, title, description, taskId, navigation, tenant: suppliedTenant, defaultStatus = "open", emptyLabel, findingTypes, excludeTypes, foldList = false, noun = "finding" }: {
  searchParams: Promise<FindingsSearchParams>; route: string; title: string; description: string; taskId?: string; navigation?: ReactNode;
  tenant?: { id: string; name: string }; defaultStatus?: "open" | "all"; emptyLabel?: string;
  findingTypes?: readonly { value: string; label: string }[];
  excludeTypes?: readonly string[];
  /** Keep the full list closed behind one line until the person asks for it or arrives with a filter. */
  foldList?: boolean;
  noun?: string;
}) {
  const query = await searchParams;
  const { status, severity, page } = findingListQuery(query, defaultStatus);
  const requestedType = Array.isArray(query.findingType) ? query.findingType[0] : query.findingType;
  const findingType = findingTypes?.find(type => type.value === requestedType)?.value;
  const tenant = suppliedTenant ?? await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  // finding_type is a real SQL predicate, so count and page both come from the DB.
  const filters = { status, severity, taskId, findingType, excludeTypes };
  const { items, total } = await fetchFindingsList(db, tenant.id, filters, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const severityOptions = Array.from(new Set([...Object.keys(SEVERITY_COLOR), ...(severity ? [severity] : [])]));
  function pageHref(number: number) {
    const params = new URLSearchParams({ status: status ?? "open" });
    if (severity) params.set("severity", severity);
    if (findingType) params.set("findingType", findingType);
    if (number > 1) params.set("page", String(number));
    return `${route}?${params}`;
  }

  const list = <>
      <form action={route} method="get" className="findings-filters">
        <label>Status<select name="status" defaultValue={status}><option value="open">Open</option><option value="resolved">Resolved</option><option value="all">All findings</option></select></label>
        <label>Severity<select name="severity" defaultValue={severity ?? ""}><option value="">All severities</option>{severityOptions.map(value => <option key={value} value={value}>{value.charAt(0).toUpperCase() + value.slice(1)}</option>)}</select></label>
        {findingTypes ? <label>Finding type<select name="findingType" defaultValue={findingType ?? ""}><option value="">All finding types</option>{findingTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label> : null}
        <button type="submit" className="findings-button">Apply filters</button>
        <Link href={route} className="findings-reset">Reset filters</Link>
      </form>
      <div className="findings-count" aria-live="polite">{total} {total === 1 ? noun : `${noun}s`} · most recently seen first</div>
      {items.length ? (
        <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Findings table">
          <table className="findings-table">
            <thead><tr><th scope="col">Check</th><th scope="col">What was found</th><th scope="col">Severity</th><th scope="col">Page</th><th scope="col">Last seen</th></tr></thead>
            <tbody>{items.map(finding => (
              <tr key={finding.id}>
                <td>{checkFor(finding.task_id).label}{finding.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</td>
                <td><Link href={`/findings/${finding.id}`} className="finding-row-link">{findingTypes?.find(type => type.value === finding.finding_type)?.label ?? issueTitle(finding.finding_type)}</Link></td>
                <td><SeverityLabel severity={finding.severity} /></td>
                <td>{finding.entity_url ? webUrl(finding.entity_url) ? <a href={webUrl(finding.entity_url)!} target="_blank" rel="noopener noreferrer" className="finding-entity-link">{finding.entity_url}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span className="finding-entity-link">{finding.entity_url}</span> : <span className="finding-muted">Whole site</span>}</td>
                <td className="finding-date"><time dateTime={new Date(finding.last_seen_at).toISOString()}>{timestamp(finding.last_seen_at)}</time></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <section className="findings-empty">
          <h2>{total > 0 ? "No findings on this page" : severity ? "No findings match these filters" : status === "open" ? "No open findings" : status === "resolved" ? "No resolved findings" : emptyLabel ?? "No findings recorded"}</h2>
          <p>{total > 0 ? "The requested page is beyond the available results." : "Change the filters to explore other recorded findings."}</p>
          <Link href={total > 0 ? pageHref(1) : `${route}?status=all${findingType ? `&findingType=${encodeURIComponent(findingType)}` : ""}`}>{total > 0 ? "Return to the first page" : "View all findings"} →</Link>
        </section>
      )}
      {total > PAGE_SIZE ? <nav className="findings-pagination" aria-label="Findings pages"><span>{page <= pages ? `Page ${page} of ${pages}` : `${pages} pages available`}</span><div>{page > 1 ? <Link href={pageHref(Math.min(page - 1, pages))}>← Previous</Link> : null}{page < pages ? <Link href={pageHref(page + 1)}>Next →</Link> : null}</div></nav> : null}
  </>;
  const arrivedWithFilter = Boolean(query.status || query.severity || query.findingType || query.page);

  return (
    <div className="findings-page">
      <header className="findings-heading">
        <div className="finding-tenant">{tenant.name}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      {navigation}
      {foldList ? <details className="queue-list" open={arrivedWithFilter}><summary>Show the full list</summary>{list}</details> : list}
    </div>
  );
}
