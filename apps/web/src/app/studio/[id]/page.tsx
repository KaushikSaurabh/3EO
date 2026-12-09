import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchArtifactDetail } from "@/lib/artifacts-data";
import { isReference } from "@/lib/artifact-kinds";
import { APPROVAL_NOTICE, canApprove, type ApprovalResult } from "@/lib/artifact-approval";
import { approveArtifactAction } from "./actions";
import { artifactPayload, artifactPeriod, countCheckMarkers, isArtifactId, splitStructureNotes, studioPageHref } from "@/lib/artifact-presentation";
import { fieldLabel, timestamp } from "@/lib/finding-presentation";
import { ArtifactStatus } from "@/components/ArtifactStatus";
import { ArtifactContent } from "@/components/ArtifactContent";
import { PrintButton } from "@/components/PrintButton";
import { periodLabel } from "@/lib/report-view";

export const dynamic = "force-dynamic";

export default async function StudioArtifactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!isArtifactId(id)) notFound();
  const requested = (await searchParams)?.approval;
  // own keys only: "constructor" / "__proto__" are `in` every object and would render an empty alert
  const notice = typeof requested === "string" && Object.prototype.hasOwnProperty.call(APPROVAL_NOTICE, requested) ? APPROVAL_NOTICE[requested as ApprovalResult] : null;
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const artifact = await fetchArtifactDetail(db, tenant.id, id);
  if (!artifact) notFound();
  const payload = artifactPayload(artifact);
  const checks = payload.type === "text" ? countCheckMarkers(payload.text) : 0;
  const lint = artifact.lint_output !== null ? splitStructureNotes(artifact.lint_output) : null;
  const reference = isReference(artifact.kind, artifact.status);
  // A report is reached from Reports and is named by the period it covers.
  const isReport = artifact.kind === "monthly_report" || artifact.kind === "audit_report";
  const title = isReport ? `${artifact.kind === "audit_report" ? "Site audit" : "Monthly report"}, ${periodLabel({ start: artifact.period_start, end: artifact.period_end })}` : fieldLabel(artifact.kind);

  return <div className="findings-page studio-page">
    <nav className="finding-breadcrumb" aria-label="Breadcrumb">{isReport ? <Link href="/reports">Reports</Link> : <Link href="/studio">Content studio</Link>}<span aria-hidden="true">/</span><span>{title}</span></nav>
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>{title}</h1>
      <div className="studio-heading-status"><ArtifactStatus status={artifact.status} kind={artifact.kind} /><span>Prepared {timestamp(artifact.generated_at)}</span>{isReport ? <PrintButton /> : null}</div>
    </header>
    <div className="drafting-shape">
      {/* Round 015: real facts in the 280px aside (Signal's assignment-sheet/
          report-sheet position), actual content in the main column - the
          closest real match to Signal's drafting/report shape, since this
          page (unlike the list pages) genuinely has one real "assignment"
          worth of facts, not an invented single-task narrative. */}
      <aside className="drafting-rail studio-review" aria-labelledby="studio-review-heading">
        <h2 id="studio-review-heading">{reference ? "About this list" : "Review"}</h2>
        <dl className="finding-details">
          <div><dt>Status</dt><dd><ArtifactStatus status={artifact.status} kind={artifact.kind} /></dd></div>
          {reference ? null : <div><dt>Approved</dt><dd>{artifact.approved_at ? <time dateTime={new Date(artifact.approved_at).toISOString()}>{timestamp(artifact.approved_at)}</time> : "Not yet"}</dd></div>}
          {artifact.approved_at ? <div><dt>Approved by</dt><dd>{artifact.approved_by_email ?? "Not recorded"}</dd></div> : null}
          <div><dt>Period covered</dt><dd><time dateTime={artifact.period_start}>{artifactPeriod(artifact.period_start)}</time> – <time dateTime={artifact.period_end}>{artifactPeriod(artifact.period_end)}</time></dd></div>
        </dl>
        {artifact.lint_output !== null ? <>
          <h3>Writing check</h3>
          <p className="finding-muted">{artifact.status === "lint_failed" ? "This draft did not pass the writing check, so it cannot be approved. The details say what to fix." : "This draft passed the writing check."}</p>
          {lint && lint.check.trim() ? <details className="studio-nested"><summary>View the check&rsquo;s details</summary><pre className="studio-recorded-text">{lint.check}</pre></details> : null}
        </> : null}
        {lint && lint.notes.length ? <>
          <h3>Structure notes</h3>
          <p className="finding-muted">The draft does not fully meet the house article structure. Fix these while reviewing, or accept them knowingly.</p>
          <ul className="studio-notes">{lint.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </> : null}
        {checks > 0 ? <p className="report-banner" role="note"><strong>{checks} {checks === 1 ? "claim needs" : "claims need"} checking.</strong> They are marked <strong>[CHECK]</strong> or <strong>[SOURCE NEEDED]</strong> in the text. Confirm each one against its source and remove the marker before you approve.</p> : null}
        {notice ? <p role={notice.ok ? "status" : "alert"} style={{ color: notice.ok ? "var(--green)" : "var(--red)", fontSize: 13 }}>{notice.text}</p> : null}
        {reference ? <p className="finding-muted">This list is for reference. It needs no approval.</p> : artifact.status === "pending_review" && canApprove(tenant.role)
          ? <form action={approveArtifactAction}><input type="hidden" name="id" value={artifact.id} /><button type="submit" className="findings-button">Approve</button></form>
          : artifact.status === "lint_failed" ? <p className="finding-muted">This draft did not pass the writing check, so it cannot be approved.</p>
          : artifact.status === "pending_review" ? <p className="finding-muted">Your role can read this but not approve it.</p> : null}
        {reference ? null : <p className="studio-note">Approving records your decision. It does not publish anything.</p>}
      </aside>
      <ArtifactContent artifact={artifact} />
    </div>
    <nav className="finding-next" aria-label="Return to the Content studio">{isReport ? <Link href="/reports">← Reports</Link> : <Link href="/studio">← Content studio</Link>}<Link href={isReport ? "/reports#all" : studioPageHref({ kind: artifact.kind }, 1)}>{isReport ? "Report history" : "More like this"} →</Link></nav>
  </div>;
}
