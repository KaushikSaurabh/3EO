import { ARTIFACT_STATUS } from "@/lib/artifact-presentation";
import type { ArtifactListItem } from "@/lib/artifacts-data";

export function ArtifactStatus({ status }: { status: ArtifactListItem["status"] }) {
  // A status the code does not know (added later in the database) must not crash the page that lists it.
  const presentation = ARTIFACT_STATUS[status] ?? { label: String(status), color: "#6b7280" };
  return <span className="finding-severity" title={status}>
    <span aria-hidden="true" className="finding-severity-dot" style={{ background: presentation.color }} />
    {presentation.label}
  </span>;
}
