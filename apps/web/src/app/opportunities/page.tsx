import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchFindingsList, type FindingListFilters } from "@/lib/findings-data";
import { SEVERITY_COLOR, timestamp, webUrl } from "@/lib/finding-presentation";
import { SeverityLabel } from "@/components/SeverityLabel";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const PAGE_SIZE = 50;

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const requestedStatus = first(query.status);
  const status: FindingListFilters["status"] = requestedStatus === "resolved" || requestedStatus === "all" ? requestedStatus : "open";
  const severity = first(query.severity)?.trim().slice(0, 80) || undefined;
  const requestedPage = Number(first(query.page));
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No tenant found</h1><p style={{ color: "var(--muted)" }}>The tenants table is empty - nothing to show yet.</p></div>;

  const { items, total } = await fetchFindingsList(db, tenant.id, { status, severity }, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const severityOptions = Array.from(new Set([...Object.keys(SEVERITY_COLOR), ...(severity ? [severity] : [])]));
  function pageHref(number: number) {
    const params = new URLSearchParams({ status: status ?? "open" });
    if (severity) params.set("severity", severity);
    if (number > 1) params.set("page", String(number));
    return `/opportunities?${params}`;
  }

  return (
    <div className="findings-page">
      <header className="findings-heading">
        <div className="finding-tenant">{tenant.name}</div>
        <h1>Opportunities</h1>
        <p>Investigate findings, inspect their evidence, and follow up on recorded work.</p>
      </header>
      <form action="/opportunities" method="get" className="findings-filters">
        <label>Status<select name="status" defaultValue={status}><option value="open">Open</option><option value="resolved">Resolved</option><option value="all">All findings</option></select></label>
        <label>Severity<select name="severity" defaultValue={severity ?? ""}><option value="">All severities</option>{severityOptions.map(value => <option key={value} value={value}>{value.charAt(0).toUpperCase() + value.slice(1)}</option>)}</select></label>
        <button type="submit" className="findings-button">Apply filters</button>
        <Link href="/opportunities" className="findings-reset">Reset filters</Link>
      </form>
      <div className="findings-count" aria-live="polite">{total} {total === 1 ? "finding" : "findings"} · most recently seen first</div>
      {items.length ? (
        <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Findings table">
          <table className="findings-table">
            <thead><tr><th scope="col">Task</th><th scope="col">Finding type</th><th scope="col">Severity</th><th scope="col">Entity URL</th><th scope="col">Last seen</th></tr></thead>
            <tbody>{items.map(finding => (
              <tr key={finding.id}>
                <td><code>{finding.task_id}</code></td>
                <td><Link href={`/findings/${finding.id}`} className="finding-row-link">{finding.finding_type}</Link></td>
                <td><SeverityLabel severity={finding.severity} /></td>
                <td>{finding.entity_url ? webUrl(finding.entity_url) ? <a href={webUrl(finding.entity_url)!} target="_blank" rel="noopener noreferrer" className="finding-entity-link">{finding.entity_url}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span className="finding-entity-link">{finding.entity_url}</span> : <span className="finding-muted">No entity URL</span>}</td>
                <td className="finding-date"><time dateTime={new Date(finding.last_seen_at).toISOString()}>{timestamp(finding.last_seen_at)}</time></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <section className="findings-empty">
          <h2>{total > 0 ? "No findings on this page" : severity ? "No findings match these filters" : status === "open" ? "No open findings" : status === "resolved" ? "No resolved findings" : "No findings recorded"}</h2>
          <p>{total > 0 ? "The requested page is beyond the available results." : "Change the filters to explore other recorded findings."}</p>
          <Link href={total > 0 ? pageHref(1) : "/opportunities?status=all"}>{total > 0 ? "Return to the first page" : "View all findings"} →</Link>
        </section>
      )}
      {total > PAGE_SIZE ? <nav className="findings-pagination" aria-label="Findings pages"><span>{page <= pages ? `Page ${page} of ${pages}` : `${pages} pages available`}</span><div>{page > 1 ? <Link href={pageHref(Math.min(page - 1, pages))}>← Previous</Link> : null}{page < pages ? <Link href={pageHref(page + 1)}>Next →</Link> : null}</div></nav> : null}
    </div>
  );
}
