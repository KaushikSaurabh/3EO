import Link from "next/link";

export default function ArtifactNotFound() {
  return <div className="findings-page"><h1>Artifact not found</h1><p className="finding-muted">This artifact is not available for the current brand.</p><Link href="/studio">Return to Content studio →</Link></div>;
}
