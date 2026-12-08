import Link from "next/link";

export default function FindingNotFound() {
  return <section className="findings-empty"><h1>Not found</h1><p>This item is not in your brand's work queue.</p><Link href="/opportunities">Back to the work queue →</Link></section>;
}
