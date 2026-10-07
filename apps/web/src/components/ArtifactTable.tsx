import Link from "next/link";
import type { ArtifactListItem } from "@/lib/artifacts-data";
import { artifactPeriod } from "@/lib/artifact-presentation";
import { fieldLabel, timestamp } from "@/lib/finding-presentation";
import { ArtifactStatus } from "@/components/ArtifactStatus";

export function ArtifactTable({ items }: { items: ArtifactListItem[] }) {
  return (
    <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Artifacts table">
        <table className="findings-table studio-list">
          <thead><tr><th scope="col">Artifact</th><th scope="col">Status</th><th scope="col">Period (UTC)</th><th scope="col">Generated</th><th scope="col">Approved</th></tr></thead>
          <tbody>{items.map(artifact => <tr key={artifact.id}>
            <td><Link href={`/studio/${artifact.id}`} className="finding-row-link">{fieldLabel(artifact.kind)}</Link><code className="studio-artifact-id">{artifact.id}</code></td>
            <td><ArtifactStatus status={artifact.status} /></td>
            <td className="studio-period"><time dateTime={artifact.period_start}>{artifactPeriod(artifact.period_start)}</time> – <time dateTime={artifact.period_end}>{artifactPeriod(artifact.period_end)}</time></td>
            <td className="finding-date"><time dateTime={new Date(artifact.generated_at).toISOString()}>{timestamp(artifact.generated_at)}</time></td>
            <td className="finding-date">{artifact.approved_at ? <time dateTime={new Date(artifact.approved_at).toISOString()}>{timestamp(artifact.approved_at)}</time> : "No timestamp recorded"}</td>
          </tr>)}</tbody>
        </table>
      </div>
  );
}
