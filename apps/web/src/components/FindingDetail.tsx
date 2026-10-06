import Link from "next/link";
import type { ArtifactSummary, FindingDetail as Finding } from "@/lib/findings-data";
import { fieldLabel, timestamp, webUrl } from "@/lib/finding-presentation";
import { SeverityLabel } from "@/components/SeverityLabel";

export const FINDING_STAGES = ["finding", "evidence", "fix", "impact"] as const;
export type FindingStage = typeof FINDING_STAGES[number];
const STAGE_LABELS = { finding: "Finding", evidence: "Evidence", fix: "Fix", impact: "Impact" };
const ARTIFACT_STATUS = {
  pending_review: { label: "Pending review", color: "var(--orange)" },
  lint_failed: { label: "Lint failed", color: "var(--red)" },
  approved: { label: "Approved", color: "var(--green)" },
};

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

function RecordedDetails({ finding }: { finding: Finding }) {
  const entries = Object.entries(finding.detail);
  const prominent = entries.filter(([key, value]) => ["message", "issue"].includes(key) && typeof value === "string" && value.trim());
  const remaining = entries.filter(([key]) => !prominent.some(([primary]) => primary === key));
  return (
    <section className="finding-section">
      <h2>Recorded evidence</h2>
      <p className="finding-muted">Details captured by {finding.task_id}. Last seen {timestamp(finding.last_seen_at)}.</p>
      {entries.length === 0 ? <p>No detail fields were recorded for this finding.</p> : null}
      {prominent.map(([key, value]) => <div className="finding-message" key={key}><h3>{fieldLabel(key)}</h3><p>{String(value)}</p></div>)}
      {remaining.length ? <dl className="finding-details">{remaining.map(([key, value]) => <div key={key}><dt title={key}>{fieldLabel(key)}</dt><dd><DetailValue value={value} /></dd></div>)}</dl> : null}
    </section>
  );
}

function Artifacts({ finding, artifacts }: { finding: Finding; artifacts: ArtifactSummary[] }) {
  return (
    <section className="finding-section">
      <h2>Artifacts from this run</h2>
      <p className="finding-muted">These artifacts share the finding’s run. That association alone does not establish that an artifact fixes this finding.</p>
      {artifacts.length === 0 ? <p>No artifacts were produced by this finding’s run.</p> : (
        <ul className="finding-artifacts">{artifacts.map(artifact => {
          const status = ARTIFACT_STATUS[artifact.status];
          return <li key={artifact.id} id={`artifact-${artifact.id}`}>
            <div><Link href={`/findings/${finding.id}/fix#artifact-${artifact.id}`}>{fieldLabel(artifact.kind)}</Link><code className="finding-artifact-id">{artifact.id}</code></div>
            <div><span className="finding-severity" title={artifact.status}><span aria-hidden="true" className="finding-severity-dot" style={{ background: status.color }} />{status.label}</span><small>Generated {timestamp(artifact.generated_at)}</small>{artifact.approved_at ? <small>Approved {timestamp(artifact.approved_at)}</small> : null}</div>
          </li>;
        })}</ul>
      )}
      {artifacts.length ? <p className="finding-muted">Artifact contents and review actions are not available on this page.</p> : null}
    </section>
  );
}

export function FindingDetail({ tenantName, finding, artifacts, stage = "finding" }: { tenantName: string; finding: Finding; artifacts: ArtifactSummary[]; stage?: FindingStage }) {
  const base = `/findings/${finding.id}`;
  const stageIndex = FINDING_STAGES.indexOf(stage);
  const sourceUrl = finding.entity_url ? webUrl(finding.entity_url) : null;
  const mainMessage = [finding.detail.message, finding.detail.issue].find(value => typeof value === "string" && value.trim());
  return (
    <div className="findings-page">
      <nav className="finding-breadcrumb" aria-label="Breadcrumb"><Link href="/opportunities">Opportunities</Link><span aria-hidden="true">/</span><span>{STAGE_LABELS[stage]}</span></nav>
      <header className="findings-heading">
        <div className="finding-tenant">{tenantName}</div>
        <div className="finding-heading-status"><SeverityLabel severity={finding.severity} /><span>{finding.resolved_at ? "Resolved" : "Open"}</span></div>
        <h1>{fieldLabel(finding.finding_type)}</h1>
        {typeof mainMessage === "string" ? <p className="finding-intro">{mainMessage}</p> : null}
        <div className="finding-meta"><span>Task <code>{finding.task_id}</code></span><span>First seen <strong>{timestamp(finding.first_seen_at)}</strong></span><span>Last seen <strong>{timestamp(finding.last_seen_at)}</strong></span></div>
        <div className="finding-entity">Entity: {finding.entity_url ? sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer">{finding.entity_url}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span>{finding.entity_url}</span> : <span className="finding-muted">No entity URL recorded</span>}</div>
      </header>
      <nav className="finding-stages" aria-label="Finding stages">{FINDING_STAGES.map((item, index) => <Link key={item} href={item === "finding" ? base : `${base}/${item}`} aria-current={item === stage ? "page" : undefined}><span aria-hidden="true">{index + 1}</span>{STAGE_LABELS[item]}</Link>)}</nav>
      {stage === "finding" ? <>
        <RecordedDetails finding={finding} />
        <Artifacts finding={finding} artifacts={artifacts} />
      </> : stage === "evidence" ? <>
        <RecordedDetails finding={finding} />
        <section className="finding-section"><h2>Observation record</h2><dl className="finding-details"><div><dt>Finding ID</dt><dd><code>{finding.id}</code></dd></div><div><dt>Finding type</dt><dd><code>{finding.finding_type}</code></dd></div><div><dt>Run ID</dt><dd><code>{finding.run_id}</code></dd></div></dl><p className="finding-muted">The entity link opens the current page. Stored detail fields above represent the recorded observation; no separate captured-page or crawler-log record is supplied here.</p></section>
      </> : stage === "fix" ? <>
        <Artifacts finding={finding} artifacts={artifacts} />
        <section className="finding-section"><h2>Implementation</h2><p>No implementation or recheck record is available in this finding’s data.</p><p className="finding-muted">An artifact’s approval status is a review decision. It does not establish that a change was deployed or that the finding was resolved.</p></section>
      </> : <>
        <section className="finding-section"><h2>Recorded outcome</h2><dl className="finding-details"><div><dt>Finding status</dt><dd>{finding.resolved_at ? "Resolved" : "Open"}</dd></div><div><dt>First seen</dt><dd>{timestamp(finding.first_seen_at)}</dd></div><div><dt>Last seen</dt><dd>{timestamp(finding.last_seen_at)}</dd></div><div><dt>Resolved at</dt><dd>{finding.resolved_at ? timestamp(finding.resolved_at) : "No resolution recorded"}</dd></div></dl><p className="finding-muted">Last seen is an observation timestamp. This record does not include an implementation timeline or recheck history.</p></section>
        <section className="finding-section"><h2>Score impact</h2><p>No measured score impact is available for this finding.</p><p className="finding-muted">The data supplied to this page does not attribute health-score changes, search traffic, or AI citations to an individual fix.</p><Link href="/">View the current Overview →</Link></section>
      </>}
      <nav className="finding-next" aria-label="Continue finding investigation">{stageIndex > 0 ? <Link href={stageIndex === 1 ? base : `${base}/${FINDING_STAGES[stageIndex - 1]}`}>← {STAGE_LABELS[FINDING_STAGES[stageIndex - 1]]}</Link> : <Link href="/opportunities">← All opportunities</Link>}{stageIndex < 3 ? <Link className="findings-button" href={`${base}/${FINDING_STAGES[stageIndex + 1]}`}>{STAGE_LABELS[FINDING_STAGES[stageIndex + 1]]} →</Link> : <Link href="/opportunities">Back to opportunities →</Link>}</nav>
    </div>
  );
}
