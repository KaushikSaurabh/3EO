import Link from "next/link";

const CONTENT_PAGES = [
  { id: "ga4", href: "/ga4-analytics", label: "Website visits" },
  { id: "health", href: "/content/on-page-health", label: "On-page content health" },
  { id: "links", href: "/content/internal-links", label: "Internal links" },
] as const;

export function ContentNav({ current }: { current: typeof CONTENT_PAGES[number]["id"] }) {
  return <nav className="content-nav" aria-label="SEO content and structure modules">
    {CONTENT_PAGES.map(page => <Link key={page.id} href={page.href} aria-current={current === page.id ? "page" : undefined}>{page.label}</Link>)}
  </nav>;
}
