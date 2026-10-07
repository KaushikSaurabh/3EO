import { ARTIFACT_STATUS } from "@/lib/artifact-presentation";
import type { ArtifactListItem } from "@/lib/artifacts-data";

export function ArtifactStatus({ status }: { status: ArtifactListItem["status"] }) {
  const presentation = ARTIFACT_STATUS[status];
  return <span className="finding-severity" title={status}>
    <span aria-hidden="true" className="finding-severity-dot" style={{ background: presentation.color }} />
    {presentation.label}
  </span>;
}
