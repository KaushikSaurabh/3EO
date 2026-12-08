import Link from "next/link";
import type { ArtifactSummary, FindingDetail as Finding } from "@/lib/findings-data";
import { ISSUE_CATALOG } from "@3eo/tasks/src/audit-report/issue-catalog.js";
import { fieldLabel, issueTitle, webUrl } from "@/lib/finding-presentation";
import { checkFor } from "@/lib/activity-data";
import { shortDate } from "@/lib/report-view";
import { SeverityLabel } from "@/components/SeverityLabel";

const day = (value: Date) => shortDate(new Date(value).toISOString());
// A draft that did not pass its own checks is not shown: there is nothing for the person to do with it.
const DRAFT_STATUS: Record<string, string> = { pending_review: "Ready for your review", approved: "Approved" };

function DetailValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="finding-muted">Not recorded</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="finding-muted">Empty list</span>;
    return <details className="finding-nested"><summary>{value.length} {value.length === 1 ? "item" : "items"}</summary><ol>{value.map((item, index) => <li key={index}><DetailValue value={item} /></li>)}</ol></details>;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length ? <details className="finding-nested"><summary>{entries.length} {entries.length === 1 ? "field" : "fields"}</summary><dl className="finding-details">{entries.map(([key, item]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd><DetailValue value={item} /></dd></div>)}</dl></details> : <span className="finding-muted">Empty object</span>;
  }
  const text = String(value);
  const url = typeof value === "string" ? webUrl(value) : null;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{text}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span className="finding-value">{text}</span>;
}

export function FindingDetail({ tenantName, finding, artifacts }: { tenantName: string; finding: Finding; artifacts: ArtifactSummary[] }) {
  const info = ISSUE_CATALOG[finding.finding_type];
  const check = checkFor(finding.task_id);
  const pageUrl = finding.entity_url ? webUrl(finding.entity_url) : null;
  const urgent = ["critical", "error"].includes(finding.severity);
  const idea = finding.severity === "info";
  const entries = Object.entries(finding.detail);
  const message = entries.find(([key, value]) => ["message", "issue"].includes(key) && typeof value === "string" && value.trim());
  const rest = entries.filter(([key]) => key !== message?.[0]);
  const drafts = artifacts.filter((artifact) => DRAFT_STATUS[artifact.status]);
  return (
    <div className="findings-page activity-page">
      <nav className="finding-breadcrumb" aria-label="Breadcrumb"><Link href="/opportunities">Work queue</Link><span aria-hidden="true">/</span><span>{idea ? "Idea" : "Issue"}</span></nav>
      <header className="findings-heading">
        <div className="finding-tenant">{tenantName}</div>
        <h1>{issueTitle(finding.finding_type)}{finding.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}</h1>
        {info ? <p className="finding-intro">{info.why}</p> : null}
      </header>

      <section className="activity-tiles" aria-label="Status">
        <div className="activity-tile"><div className="activity-tile-label">Status</div><div className="activity-tile-value finding-tile-word">{finding.resolved_at ? "Resolved" : "Open"}</div><div className="activity-tile-meta">{finding.resolved_at ? `Resolved on ${day(finding.resolved_at)}` : idea ? "An idea to act on, not a fault" : urgent ? "Urgent: fix this first" : "Not urgent"}</div></div>
        <div className="activity-tile"><div className="activity-tile-label">First found</div><div className="activity-tile-value finding-tile-word">{day(finding.first_seen_at)}</div><div className="activity-tile-meta">By the {check.label} check</div></div>
        <div className="activity-tile"><div className="activity-tile-label">Last checked</div><div className="activity-tile-value finding-tile-word">{day(finding.last_seen_at)}</div><div className="activity-tile-meta">{finding.resolved_at ? "The last time it was seen" : "Still there on this date"}</div></div>
        <div className="activity-tile"><div className="activity-tile-label">Where</div><div className="activity-tile-value finding-tile-where">{finding.entity_url ? pageUrl ? <a href={pageUrl} target="_blank" rel="noopener noreferrer">{finding.entity_url}<span className="visually-hidden"> (opens in a new tab)</span></a> : finding.entity_url : "The whole site"}</div></div>
      </section>

      {info ? <section className="activity-panel">
        <h2>How to fix it</h2>
        <p className="finding-fix">{info.fix}</p>
        {check.href && check.href !== "/opportunities" ? <p className="activity-note"><Link href={check.href}>Open {check.label} →</Link></p> : null}
      </section> : null}

      {drafts.length ? <section className="activity-panel">
        <h2>Prepared for you by the same check</h2>
        <ul className="activity-actions">{drafts.map((artifact) => <li key={artifact.id}>
          <div><strong>{fieldLabel(artifact.kind)}</strong><span>{DRAFT_STATUS[artifact.status]} · prepared {day(artifact.generated_at)}</span></div>
          <Link href={`/studio/${artifact.id}`} className="findings-button">{artifact.status === "approved" ? "Open it" : "Review it"}</Link>
        </li>)}</ul>
      </section> : null}

      <section className="activity-panel">
        <h2>What was recorded</h2>
        {entries.length === 0 ? <p className="finding-muted">Nothing further was recorded.</p> : null}
        {/* A stored code word ("canonical_mismatch") is turned into words; a sentence is shown as written. */}
        {message ? <p className="finding-fix">{/^[a-z0-9_]+$/.test(String(message[1])) ? fieldLabel(String(message[1])) : String(message[1])}</p> : null}
        {rest.length ? <dl className="finding-details">{rest.map(([key, value]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd><DetailValue value={value} /></dd></div>)}</dl> : null}
      </section>

      <nav className="finding-next" aria-label="Back"><Link href="/opportunities">← Back to the work queue</Link></nav>
    </div>
  );
}
