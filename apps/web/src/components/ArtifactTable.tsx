import Link from "next/link";
import type { ArtifactListItem } from "@/lib/artifacts-data";
import { artifactPeriod } from "@/lib/artifact-presentation";
import { fieldLabel } from "@/lib/finding-presentation";

const day = (value: Date) => artifactPeriod(new Date(value).toISOString().slice(0, 10));
import { ArtifactStatus } from "@/components/ArtifactStatus";

export function ArtifactTable({ items }: { items: ArtifactListItem[] }) {
  return (
    <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Drafts and reports">
        <table className="findings-table studio-list">
          <thead><tr><th scope="col">Item</th><th scope="col">Status</th><th scope="col">Period covered</th><th scope="col">Prepared</th><th scope="col">Approved</th></tr></thead>
          <tbody>{items.map(artifact => <tr key={artifact.id}>
            <td><Link href={`/studio/${artifact.id}`} className="finding-row-link">{fieldLabel(artifact.kind)}</Link></td>
            <td><ArtifactStatus status={artifact.status} kind={artifact.kind} /></td>
            <td className="studio-period"><time dateTime={artifact.period_start}>{artifactPeriod(artifact.period_start)}</time>{artifact.period_end !== artifact.period_start ? <> – <time dateTime={artifact.period_end}>{artifactPeriod(artifact.period_end)}</time></> : null}</td>
            <td className="finding-date"><time dateTime={new Date(artifact.generated_at).toISOString()}>{day(artifact.generated_at)}</time></td>
            <td className="finding-date">{artifact.approved_at ? <time dateTime={new Date(artifact.approved_at).toISOString()}>{day(artifact.approved_at)}</time> : "Not yet"}</td>
          </tr>)}</tbody>
        </table>
      </div>
  );
}
