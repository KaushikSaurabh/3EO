import type { ArtifactDetail } from "@/lib/artifacts-data";
import { artifactPayload, emphasiseCheckMarkers } from "@/lib/artifact-presentation";
import { fieldLabel, webUrl } from "@/lib/finding-presentation";
import { parseAuditReport, parseBacklinkList, parseMonthlyReport } from "@/lib/report-view";
import { MarkdownContent } from "@/components/MarkdownContent";
import { MonthlyReportView } from "@/components/MonthlyReportView";
import { AuditReportView } from "@/components/AuditReportView";
import { BacklinkListView } from "@/components/BacklinkListView";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function PayloadValue({ value }: { value: unknown }) {
  if (value === null) return <span className="finding-muted">No value recorded</span>;
  if (value === undefined) return <span className="finding-muted">Not recorded</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="finding-muted">Empty list</span>;
    const records = value.every(isRecord) ? value as Record<string, unknown>[] : null;
    const columns = records ? Array.from(new Set(records.flatMap(row => Object.keys(row)))) : [];
    return <details className="studio-nested" open>
      <summary>{value.length} {value.length === 1 ? "item" : "items"}</summary>
      {records && columns.length ? (
        <div className="studio-payload-table-wrap" role="region" aria-label="Recorded payload rows" tabIndex={0}>
          <table className="findings-table studio-payload-table">
            <caption className="visually-hidden">Recorded fields for {records.length} payload rows</caption>
            <thead><tr>{columns.map(key => <th key={key} scope="col" title={key}>{fieldLabel(key)}</th>)}</tr></thead>
            <tbody>{records.map((row, index) => <tr key={index}>{columns.map(key => <td key={key}><PayloadValue value={Object.hasOwn(row, key) ? row[key] : undefined} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <ol>{value.map((item, index) => <li key={index}><PayloadValue value={item} /></li>)}</ol>}
    </details>;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    return entries.length ? <dl className="studio-payload-fields">{entries.map(([key, item]) => (
      <div key={key}><dt title={key}>{fieldLabel(key)}</dt><dd><PayloadValue value={item} /></dd></div>
    ))}</dl> : <span className="finding-muted">Empty object</span>;
  }
  if (value === "") return <span className="finding-muted">Empty text (recorded)</span>;
  const url = typeof value === "string" ? webUrl(value) : null;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{String(value)}<span className="visually-hidden"> (opens in a new tab)</span></a> : <span className="studio-payload-text">{String(value)}</span>;
}

// Kinds whose text is code, not prose: shown as-is in a code block, never reflowed as Markdown.
const CODE_KINDS = new Set(["schema_json"]);

export function ArtifactContent({ artifact }: { artifact: Pick<ArtifactDetail, "content" | "storage_ref"> & { kind?: string } }) {
  const payload = artifactPayload(artifact);
  if (payload.type === "text") {
    if (!payload.text.trim()) return <section className="studio-content" aria-labelledby="studio-content-heading">
      <h2 id="studio-content-heading">Drafted content</h2>
      <p>The recorded draft text is empty.</p>
    </section>;
    const code = artifact.kind !== undefined && CODE_KINDS.has(artifact.kind);
    return <section className="studio-content" aria-labelledby="studio-content-heading">
      <h2 id="studio-content-heading">Drafted content</h2>
      {code ? <pre className="studio-recorded-text">{payload.text}</pre> : <MarkdownContent text={emphasiseCheckMarkers(payload.text)} />}
      {code ? null : <details className="studio-nested"><summary>View the original text</summary><div className="studio-draft">{payload.text}</div></details>}
    </section>;
  }
  if (payload.type === "structured") {
    const monthly = artifact.kind === "monthly_report" ? parseMonthlyReport(payload.value) : null;
    if (monthly) return <MonthlyReportView report={monthly} />;
    const audit = artifact.kind === "audit_report" ? parseAuditReport(payload.value) : null;
    if (audit) return <AuditReportView report={audit} />;
    const backlinks = artifact.kind === "backlink_list" ? parseBacklinkList(payload.value) : null;
    if (backlinks) return <BacklinkListView list={backlinks} />;
    if (artifact.kind === "monthly_report" || artifact.kind === "audit_report") {
      return <section className="studio-content" aria-labelledby="studio-content-heading">
        <h2 id="studio-content-heading">Older report format</h2>
        <p className="report-banner" role="note">This report was made with an earlier format whose figures can be wrong (some totals were added up when they should have been averaged, and some severities were miscounted). It will be replaced when the report is regenerated. Do not rely on the data below.</p>
        <details className="studio-nested"><summary>View the recorded data anyway</summary><PayloadValue value={payload.value} /></details>
      </section>;
    }
  }
  if (payload.type === "invalid") {
    return <section className="studio-content" aria-labelledby="studio-content-heading">
      <h2 id="studio-content-heading">Payload could not be read</h2>
      <p>No drafted text is stored, and the recorded inline payload is not valid JSON.</p>
      <details className="studio-nested"><summary>View the recorded unparsed value</summary><pre className="studio-recorded-text">{payload.recorded || "The recorded value is empty."}</pre></details>
    </section>;
  }
  return <section className="studio-content" aria-labelledby="studio-content-heading">
    <h2 id="studio-content-heading">Recorded payload</h2>
    <PayloadValue value={payload.value} />
  </section>;
}
