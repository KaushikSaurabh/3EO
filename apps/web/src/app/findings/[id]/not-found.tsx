import Link from "next/link";

export default function FindingNotFound() {
  return <section className="findings-empty"><h1>Finding not found</h1><p>This finding or stage is unavailable for the current tenant.</p><Link href="/opportunities">Return to opportunities →</Link></section>;
}
