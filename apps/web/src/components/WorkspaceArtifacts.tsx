import Link from "next/link";
import { db } from "@/lib/db";
import { fetchArtifactsList } from "@/lib/artifacts-data";
import { studioPageHref, STUDIO_REVIEW_NOTICE } from "@/lib/artifact-presentation";
import { ArtifactTable } from "@/components/ArtifactTable";

export async function WorkspaceArtifacts({ tenantId, kind, title, description, emptyTitle, emptyDescription }: {
  tenantId: string; kind: string; title: string; description: string; emptyTitle: string; emptyDescription: string;
}) {
  // Unfiltered review status: audit findings filters do not hide drafts.
  const { items, total } = await fetchArtifactsList(db, tenantId, { kind }, 50, 0);
  const headingId = `workspace-artifacts-${kind}`;
  return <section className="content-artifacts" aria-labelledby={headingId}>
    <h2 id={headingId}>{title}</h2>
    <p className="content-description">{description}</p>
    <p className="findings-count">{total} {total === 1 ? "artifact" : "artifacts"} · most recently generated first{total > items.length ? ` · showing the latest ${items.length}` : ""}</p>
    {items.length ? <ArtifactTable items={items} /> : <div className="content-empty">
      <h3>{emptyTitle}</h3><p>{emptyDescription}</p>
    </div>}
    <Link className="content-studio-link" href={studioPageHref({ kind }, 1)}>View all in Content studio →</Link>
    <p className="studio-review-note">{STUDIO_REVIEW_NOTICE}</p>
  </section>;
}
