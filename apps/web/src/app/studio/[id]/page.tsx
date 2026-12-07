import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactDetail } from "@/lib/artifacts-data";
import { APPROVAL_NOTICE, canApprove, type ApprovalResult } from "@/lib/artifact-approval";
import { approveArtifactAction } from "./actions";
import { STUDIO_DETAIL_NOTICE, artifactPeriod, isArtifactId, studioPageHref } from "@/lib/artifact-presentation";
import { fieldLabel, timestamp } from "@/lib/finding-presentation";
import { ArtifactStatus } from "@/components/ArtifactStatus";
import { ArtifactContent } from "@/components/ArtifactContent";

export const dynamic = "force-dynamic";

export default async function StudioArtifactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!isArtifactId(id)) notFound();
  const requested = (await searchParams)?.approval;
  const notice = typeof requested === "string" && requested in APPROVAL_NOTICE ? APPROVAL_NOTICE[requested as ApprovalResult] : null;
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No tenant found</h1><p className="finding-muted">The tenants table is empty - nothing to show yet.</p></div>;
  const artifact = await fetchArtifactDetail(db, tenant.id, id);
  if (!artifact) notFound();

  return <div className="findings-page studio-page">
    <nav className="finding-breadcrumb" aria-label="Breadcrumb"><Link href="/studio">Content studio</Link><span aria-hidden="true">/</span><span>{fieldLabel(artifact.kind)}</span></nav>
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>{fieldLabel(artifact.kind)}</h1>
      <div className="studio-heading-status"><ArtifactStatus status={artifact.status} /><span>Generated {timestamp(artifact.generated_at)}</span></div>
      <p className="studio-review-note">{STUDIO_DETAIL_NOTICE}</p>
    </header>
    <div className="drafting-shape">
      {/* Round 015: real facts in the 280px aside (Signal's assignment-sheet/
          report-sheet position), actual content in the main column - the
          closest real match to Signal's drafting/report shape, since this
          page (unlike the list pages) genuinely has one real "assignment"
          worth of facts, not an invented single-task narrative. */}
      <aside className="drafting-rail studio-review" aria-labelledby="studio-review-heading">
        <h2 id="studio-review-heading">Review record</h2>
        <dl className="finding-details">
          <div><dt>Status</dt><dd><ArtifactStatus status={artifact.status} /></dd></div>
          <div><dt>Attempt count</dt><dd>{artifact.attempt_count}</dd></div>
          <div><dt>Approved at</dt><dd>{artifact.approved_at ? <time dateTime={new Date(artifact.approved_at).toISOString()}>{timestamp(artifact.approved_at)}</time> : "No approval timestamp recorded"}</dd></div>
          {artifact.approved_at ? <div><dt>Approved by</dt><dd>{artifact.approved_by_email ?? "Not recorded (approved before sign-in existed)"}</dd></div> : null}
          <div><dt>Period (UTC)</dt><dd><time dateTime={artifact.period_start}>{artifactPeriod(artifact.period_start)}</time> – <time dateTime={artifact.period_end}>{artifactPeriod(artifact.period_end)}</time></dd></div>
          <div><dt>Artifact ID</dt><dd><code>{artifact.id}</code></dd></div>
          <div><dt>Kind</dt><dd><code>{artifact.kind}</code></dd></div>
          <div><dt>Run ID</dt><dd><code>{artifact.run_id}</code></dd></div>
        </dl>
        {artifact.lint_output !== null ? <>
          <h3>Writing quality check</h3>
          <p className="finding-muted">{artifact.status === "lint_failed" ? "This draft did not pass the automatic writing check, so it cannot be approved. The details say what to fix." : "This draft passed the automatic writing check."}</p>
          {artifact.lint_output.trim() ? <details className="studio-nested"><summary>View the check&rsquo;s details</summary><pre className="studio-recorded-text">{artifact.lint_output}</pre></details> : null}
        </> : null}
        {notice ? <p role={notice.ok ? "status" : "alert"} style={{ color: notice.ok ? "var(--green)" : "var(--red)", fontSize: 13 }}>{notice.text}</p> : null}
        {artifact.status === "pending_review" && canApprove(tenant.role)
          ? <form action={approveArtifactAction}><input type="hidden" name="id" value={artifact.id} /><button type="submit" className="findings-button">Approve</button></form>
          : artifact.status === "lint_failed" ? <p className="finding-muted">This draft failed the lint check, so it cannot be approved.</p>
          : artifact.status === "pending_review" ? <p className="finding-muted">Your role can read this but not approve it.</p> : null}
        <p className="studio-note">Approval is a review decision. It does not establish that content was published or a change was deployed.</p>
      </aside>
      <ArtifactContent artifact={artifact} />
    </div>
    <nav className="finding-next" aria-label="Return to Studio"><Link href="/studio">← All artifacts</Link><Link href={studioPageHref({ kind: artifact.kind }, 1)}>More {fieldLabel(artifact.kind).toLowerCase()} artifacts →</Link></nav>
  </div>;
}
