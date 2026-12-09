import Link from "next/link";

const TECHNICAL_PAGES = [
  { id: "gsc", href: "/technical/gsc-health", label: "Google indexing health" },
  { id: "sitemap", href: "/technical/sitemap", label: "Sitemap monitoring" },
  { id: "cwv", href: "/technical/core-web-vitals", label: "Core Web Vitals" },
] as const;

export function TechnicalNav({ current }: { current: typeof TECHNICAL_PAGES[number]["id"] }) {
  return <nav className="technical-nav" aria-label="Technical SEO modules">
    {TECHNICAL_PAGES.map(page => <Link key={page.id} href={page.href} aria-current={current === page.id ? "page" : undefined}>{page.label}</Link>)}
  </nav>;
}
