import Link from "next/link";

export default function ArtifactNotFound() {
  return <div className="findings-page"><h1>Item not found</h1><p className="finding-muted">This item is not available for this brand.</p><Link href="/studio">Return to Content studio →</Link></div>;
}
