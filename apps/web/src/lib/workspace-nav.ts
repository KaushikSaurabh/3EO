// Single source of truth for the sidebar's workspace groups, their real
// sub-pages, and the breadcrumb section name - shared by Sidebar.tsx and
// TopbarSection.tsx so the two stay consistent. Sub-item hrefs/labels are
// copied from each workspace's existing per-page nav component
// (TechnicalNav, AnswersNav, etc.) verbatim, not re-invented.
export interface SubItem {
  href: string;
  label: string;
}

export interface NavGroup {
  id: string;
  label: string;
  href: string;
  destination: string;
  prefixes: string[];
  subItems?: SubItem[];
}

export const TOP_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/opportunities", label: "Work queue" },
  { href: "/activity", label: "Activity" },
] as const;

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "technical", label: "Technical SEO", href: "/technical/gsc-health",
    destination: "Health · Sitemaps · Core Web Vitals", prefixes: ["/technical"],
    subItems: [
      { href: "/technical/gsc-health", label: "Google indexing health" },
      { href: "/technical/sitemap", label: "Sitemap monitoring" },
      { href: "/technical/core-web-vitals", label: "Core Web Vitals" },
    ],
  },
  {
    id: "search", label: "SEO · Search intelligence", href: "/search-analytics",
    destination: "Analytics · Keywords · Ranks · Competitors", prefixes: ["/search-analytics", "/search/"],
    subItems: [
      { href: "/search-analytics", label: "Search analytics" },
      { href: "/search/keyword-research", label: "Keyword research" },
      { href: "/search/rank-tracking", label: "Rank tracking" },
      { href: "/search/competitor-benchmark", label: "Competitor benchmark" },
    ],
  },
  {
    id: "content", label: "SEO · Content & structure", href: "/ga4-analytics",
    destination: "GA4 · Content health · Internal links", prefixes: ["/ga4-analytics", "/content"],
    subItems: [
      { href: "/ga4-analytics", label: "GA4 analytics" },
      { href: "/content/on-page-health", label: "On-page content health" },
      { href: "/content/internal-links", label: "Internal links" },
    ],
  },
  {
    id: "backlinks", label: "SEO · Backlinks", href: "/backlinks",
    destination: "Summary snapshots · Backlink lists", prefixes: ["/backlinks"],
  },
  {
    id: "answers", label: "AEO · Answer readiness", href: "/answers/discovery-files",
    destination: "Audits · Schema drafts · Alt-text drafts · Answer drafts", prefixes: ["/answers"],
    subItems: [
      { href: "/answers/crawler-access", label: "AI crawler access" },
      { href: "/answers/schema-validation", label: "Schema validation" },
      { href: "/answers/discovery-files", label: "AI discovery files" },
      { href: "/answers/image-alt-text", label: "Image alt-text audit" },
      { href: "/answers/citation-setup", label: "AI citation setup" },
      { href: "/answers/schema-generation", label: "Schema generation" },
      { href: "/answers/alt-text-generation", label: "Alt-text generation" },
      { href: "/answers/direct-answer-optimization", label: "Direct-answer optimization" },
    ],
  },
  {
    id: "ai", label: "GEO · AI visibility", href: "/ai/citation-tracking",
    destination: "Citations · Competitor discovery · Battlecards", prefixes: ["/ai"],
    subItems: [
      { href: "/ai/citation-tracking", label: "AI citation tracking" },
      { href: "/ai/citation-tracking?findingType=ai_citation_discovered_competitor", label: "Competitor discovery" },
      { href: "/ai/battlecards", label: "Competitor battlecards" },
    ],
  },
  {
    id: "studio", label: "Content studio", href: "/studio",
    destination: "Drafts and reports to review", prefixes: ["/studio"],
  },
  {
    id: "reports", label: "Reports", href: "/reports",
    destination: "Monthly reports · Audit reports", prefixes: ["/reports"],
  },
  {
    id: "settings", label: "Settings", href: "/settings/brand",
    destination: "Brand · Organization · People", prefixes: ["/settings"],
    subItems: [
      { href: "/settings/brand", label: "Brand settings" },
      { href: "/settings/organization", label: "Organization" },
      { href: "/settings/people", label: "People and access" },
    ],
  },
];

export function isGroupActive(pathname: string, group: NavGroup) {
  return group.prefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`));
}

// Real bug found live (round 014): two sub-items can share a pathname and
// differ only by query string (citation-tracking vs. its own "Competitor
// discovery" preset, ?findingType=...). Matching on pathname alone made
// both show active simultaneously. A query-qualified item requires an
// exact query match; a bare item defers to any sibling whose query
// matches the current one, so exactly one item is ever active. Every
// other group's sub-items have no "?" in their href, so this is a no-op
// for them - same behavior as before, just a shared implementation.
export function isSubItemActive(pathname: string, search: string, item: SubItem, siblings: SubItem[]): boolean {
  const [itemPath, itemQuery] = item.href.split("?");
  if (pathname !== itemPath) return false;
  if (itemQuery) return search === itemQuery;
  return !siblings.some((sibling) => {
    const [siblingPath, siblingQuery] = sibling.href.split("?");
    return siblingPath === pathname && !!siblingQuery && siblingQuery === search;
  });
}

// Breadcrumb section name for the topbar - checks top-level links, then
// workspace groups (longest/most specific matching prefix first so e.g.
// "/search/keyword-research" doesn't resolve to the group's generic label
// when a sub-item name is more specific). Query-aware for the same reason
// isSubItemActive is - otherwise the breadcrumb would always say "AI
// citation tracking" even while viewing the Competitor discovery preset.
export function sectionNameForPath(pathname: string, search: string = ""): string {
  // Reached from the Overview's score, no longer a sidebar link of its own.
  if (pathname === "/composite-health") return "Composite health";
  for (const link of TOP_LINKS) {
    if (pathname === link.href || (link.href !== "/" && pathname.startsWith(`${link.href}/`))) return link.label;
  }
  for (const group of NAV_GROUPS) {
    const subMatch = group.subItems?.find((item) => isSubItemActive(pathname, search, item, group.subItems!));
    if (subMatch) return subMatch.label;
  }
  for (const group of NAV_GROUPS) {
    if (isGroupActive(pathname, group)) return group.label;
  }
  return "3EO";
}
