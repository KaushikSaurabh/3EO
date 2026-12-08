import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactsList } from "@/lib/artifacts-data";
import { ARTIFACT_STATUS, STUDIO_REVIEW_NOTICE, studioQuery, studioPageHref, type StudioSearchParams } from "@/lib/artifact-presentation";
import { fieldLabel } from "@/lib/finding-presentation";
import { ArtifactTable } from "@/components/ArtifactTable";
import { ArtifactRail } from "@/components/ArtifactRail";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;
// Confirmed kinds from the dispatched contract, not example artifacts.
const KNOWN_KINDS = ["blog_post_draft", "audit_report", "backlink_list", "content_health_triage", "direct_answer_suggestions", "monthly_report", "page_speed_recommendations"];

export default async function StudioPage({ searchParams }: { searchParams: Promise<StudioSearchParams> }) {
  const { kind, status, page } = studioQuery(await searchParams);
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const filters = { kind, status };
  const { items, total } = await fetchArtifactsList(db, tenant.id, filters, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const kinds = Array.from(new Set([...KNOWN_KINDS, ...items.map(item => item.kind), ...(kind ? [kind] : [])]));

  return <div className="findings-page studio-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Content studio</h1>
      <p>Drafts and reports prepared for you. Open one to read it and approve it.</p>
    </header>
    <nav className="studio-views" aria-label="Studio views">
      <Link href="/studio" aria-current={!kind && !status ? "page" : undefined}>Everything</Link>
      <Link href="/studio?kind=blog_post_draft" aria-current={kind === "blog_post_draft" && !status ? "page" : undefined}>Blog post drafts</Link>
      <Link href="/studio/articles">Write an article</Link>
    </nav>
    <div className="drafting-shape">
      <ArtifactRail tenantId={tenant.id} kind={kind || undefined} />
      <div>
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
        <p className="studio-review-note">{STUDIO_REVIEW_NOTICE}</p>
      </div>
    </div>
  </div>;
}
