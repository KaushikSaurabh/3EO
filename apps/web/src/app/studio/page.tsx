import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactsList, fetchArtifactsStatusBreakdown, type ArtifactListItem } from "@/lib/artifacts-data";
import { fetchArticleUsage } from "@/lib/article-requests";
import { ARTIFACT_STATUS, STUDIO_REVIEW_NOTICE, artifactPeriod, studioQuery, studioPageHref, type StudioSearchParams } from "@/lib/artifact-presentation";
import { fieldLabel } from "@/lib/finding-presentation";
import { ArtifactTable } from "@/components/ArtifactTable";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;
// Confirmed kinds from the dispatched contract, not example artifacts.
const KNOWN_KINDS = ["blog_post_draft", "audit_report", "backlink_list", "content_health_triage", "direct_answer_suggestions", "monthly_report", "page_speed_recommendations"];

export default async function StudioPage({ searchParams }: { searchParams: Promise<StudioSearchParams> }) {
  const { kind, status, page } = studioQuery(await searchParams);
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const filters = { kind, status };
  const now = new Date();
  const [{ items, total }, breakdown, ready, articles] = await Promise.all([
    fetchArtifactsList(db, tenant.id, filters, PAGE_SIZE, (page - 1) * PAGE_SIZE),
    fetchArtifactsStatusBreakdown(db, tenant.id, {}),
    // ponytail: the 200 newest items waiting for review, grouped here; a grouped query if a brand ever has more.
    fetchArtifactsList(db, tenant.id, { status: "pending_review" }, 200, 0),
    fetchArticleUsage(db, tenant.id, now),
  ]);
  const of = (wanted: string) => breakdown.find((row) => row.status === wanted)?.count ?? 0;
  const day = (value: Date) => artifactPeriod(new Date(value).toISOString().slice(0, 10));
  // Newest first within each type, so the first item of a group is the one to open.
  const groups = Array.from(ready.items.reduce((map, item) => map.set(item.kind, [...(map.get(item.kind) ?? []), item]), new Map<string, ArtifactListItem[]>()));
  const arrivedWithFilter = Boolean(kind || status || page > 1);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const kinds = Array.from(new Set([...KNOWN_KINDS, ...items.map(item => item.kind), ...(kind ? [kind] : [])]));

  return <div className="findings-page studio-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Content studio</h1>
      <p>{of("pending_review") ? `${of("pending_review")} ${of("pending_review") === 1 ? "item is" : "items are"} ready for your review. Open one to read it and approve it.` : "Nothing is waiting for your review."}</p>
    </header>
    <section className="activity-tiles" aria-label="The studio in numbers">
      <Link href="/studio?status=pending_review#all" className="activity-tile overview-chart"><div className="activity-tile-label">Ready for your review</div><div className="activity-tile-value">{of("pending_review")}</div><div className="activity-tile-meta">{ready.items[0] ? `Newest prepared ${day(ready.items[0].generated_at)}` : "You are up to date"}</div></Link>
      <Link href="/studio?status=approved#all" className="activity-tile overview-chart"><div className="activity-tile-label">Approved</div><div className="activity-tile-value">{of("approved")}</div><div className="activity-tile-meta">Read and approved so far</div></Link>
      <Link href="/studio?status=lint_failed#all" className="activity-tile overview-chart"><div className="activity-tile-label">Did not pass checks</div><div className="activity-tile-value">{of("lint_failed")}</div><div className="activity-tile-meta">Held back, so they cannot be approved</div></Link>
      <Link href="/studio?status=reference#all" className="activity-tile overview-chart"><div className="activity-tile-label">For reference</div><div className="activity-tile-value">{of("reference")}</div><div className="activity-tile-meta">Lists of figures, no approval needed</div></Link>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>Review next</h2>
        {groups.length ? <ul className="activity-actions">
          {groups.map(([groupKind, list]) => <li key={groupKind}>
            <div>
              <strong>{fieldLabel(groupKind)}</strong>
              <span>{list.length} ready · newest prepared {day(list[0].generated_at)}{list.length > 1 ? <> · <Link href={`/studio?kind=${encodeURIComponent(groupKind)}&status=pending_review#all`}>see all {list.length}</Link></> : null}</span>
            </div>
            <Link href={`/studio/${list[0].id}`} className="findings-button">{list.length > 1 ? "Open the newest" : "Open it"}<span className="visually-hidden">: {fieldLabel(groupKind)}</span></Link>
          </li>)}
        </ul> : <p className="finding-muted">Nothing is waiting for your review.</p>}
        <p className="activity-note">{STUDIO_REVIEW_NOTICE}</p>
      </section>
      <div>
      <section className="activity-panel">
        <h2>Articles this month</h2>
        <div className="overview-allowance">
          <div><strong>{articles.used} of {articles.cap}</strong><span>requested in {articles.monthLabel}</span></div>
          <Link href="/studio/articles" className="findings-button">{articles.remaining > 0 ? "Request an article" : "See your articles"}</Link>
        </div>
        <div className="activity-meter" role="img" aria-label={`${articles.used} of ${articles.cap} articles requested this month`}><span style={{ width: `${articles.cap ? Math.min(100, (articles.used / articles.cap) * 100) : 0}%` }} /></div>
      </section>
      </div>
    </div>

    <h2 id="all" className="overview-section-title">Everything prepared</h2>
    <details className="queue-list" open={arrivedWithFilter}>
      <summary>Show the full list</summary>
        <form action="/studio" method="get" className="findings-filters">
          <label>Type<select name="kind" defaultValue={kind ?? ""}><option value="">All types</option>{kinds.map(value => <option key={value} value={value}>{fieldLabel(value)}</option>)}</select></label>
          <label>Status<select name="status" defaultValue={status ?? ""}><option value="">All statuses</option>{Object.entries(ARTIFACT_STATUS).map(([value, presentation]) => <option key={value} value={value}>{presentation.label}</option>)}</select></label>
          <button type="submit" className="findings-button">Apply filters</button>
          <Link href="/studio" className="findings-reset">Reset filters</Link>
        </form>
        <p className="findings-count">{total} {total === 1 ? "item" : "items"} · newest first</p>
        {items.length ? (
          <ArtifactTable items={items} />
        ) : (
          <section className="findings-empty">
            <h2>{total > 0 ? "Nothing on this page" : kind === "blog_post_draft" ? status ? "No blog post drafts with this status" : "No blog post drafts yet" : kind || status ? "Nothing matches these filters" : "Nothing has been prepared yet"}</h2>
            <p>{total > 0 ? "The requested page is beyond the available results." : kind === "blog_post_draft" && !status ? "No blog post has been drafted for this brand yet. Other drafts and reports are under Everything." : "Change the filters to see other drafts and reports."}</p>
            <Link href={total > 0 ? studioPageHref(filters, 1) : "/studio"}>{total > 0 ? "Return to the first page" : "See everything"} →</Link>
          </section>
        )}
        {total > PAGE_SIZE ? <nav className="findings-pagination" aria-label="Pages"><span>{page <= pages ? `Page ${page} of ${pages}` : `${pages} pages available`}</span><div>{page > 1 ? <Link href={studioPageHref(filters, Math.min(page - 1, pages))}>← Previous</Link> : null}{page < pages ? <Link href={studioPageHref(filters, page + 1)}>Next →</Link> : null}</div></nav> : null}
    </details>
  </div>;
}
