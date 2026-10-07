import Link from "next/link";
import { GEO_DISCOVERY_HREF } from "@/lib/geo-navigation";

const GEO_PAGES = [
  { id: "citations", href: "/ai/citation-tracking", label: "AI citation tracking" },
  { id: "discovery", href: GEO_DISCOVERY_HREF, label: "Competitor discovery" },
  { id: "battlecards", href: "/ai/battlecards", label: "Competitor battlecards" },
] as const;

export function GeoNav({ current }: { current: typeof GEO_PAGES[number]["id"] }) {
  return <nav className="geo-nav" aria-label="GEO AI visibility modules">
    {GEO_PAGES.map(page => <Link key={page.id} href={page.href} aria-current={current === page.id ? "page" : undefined}>{page.label}</Link>)}
  </nav>;
}
