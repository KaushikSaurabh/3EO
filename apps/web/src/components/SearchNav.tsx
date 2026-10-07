import Link from "next/link";
import { SEARCH_MODULES, type SearchModuleId } from "@/lib/search-navigation";

export function SearchNav({ current }: { current: "analytics" | SearchModuleId }) {
  return <nav className="search-nav" aria-label="SEO search intelligence modules">
    <Link href="/search-analytics" aria-current={current === "analytics" ? "page" : undefined}>Search analytics</Link>
    {Object.entries(SEARCH_MODULES).map(([id, module]) => <Link key={id} href={module.href} aria-current={current === id ? "page" : undefined}>{module.label}</Link>)}
  </nav>;
}
