import { ARTIFACT_STATUS } from "@/lib/artifact-presentation";
import { isReference } from "@/lib/artifact-kinds";

export function ArtifactStatus({ status, kind = "" }: { status: string; kind?: string }) {
  // A status the code does not know (added later in the database) must not crash the page that lists it.
  const key = (isReference(kind, status) ? "reference" : status) as keyof typeof ARTIFACT_STATUS;
  const presentation = ARTIFACT_STATUS[key] ?? { label: "In progress", color: "#6b7280" };
  return <span className="finding-severity">
    <span aria-hidden="true" className="finding-severity-dot" style={{ background: presentation.color }} />
    {presentation.label}
  </span>;
}
