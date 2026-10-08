"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Nav shape matches the approved Signal design (apps/web/signal/navigation.js
// signalNavigationGroups) - 8 capability groups explicitly naming
// SEO/AEO/GEO, per CLAUDE_HANDOFF.md's "preserve these decisions".
// All eight workspace groups now have real routes. Keep the fallback for
// any future group until its destination is implemented.
const NAV_GROUPS = [
  { id: "technical", label: "Technical SEO" },
  { id: "search", label: "SEO · Search intelligence" },
  { id: "content", label: "SEO · Content & structure" },
  { id: "backlinks", label: "SEO · Backlinks" },
  { id: "answers", label: "AEO · Answer readiness" },
  { id: "ai", label: "GEO · AI visibility" },
  { id: "studio", label: "SEO · Content studio" },
  { id: "reports", label: "Reports" },
] as const;

// Only these destinations are implemented within the capability groups.
// `prefixes` is every real route segment that should light this group up -
// most groups have one, "search" and "content" each span two real roots.
const WORKSPACE_LINKS: Record<string, { href: string; destination: string; prefixes: string[] }> = {
  technical: { href: "/technical/gsc-health", destination: "Health · Sitemaps · Core Web Vitals", prefixes: ["/technical"] },
  search: { href: "/search-analytics", destination: "Analytics · Keywords · Ranks · Competitors", prefixes: ["/search-analytics", "/search/"] },
  content: { href: "/ga4-analytics", destination: "GA4 · Content health · Internal links", prefixes: ["/ga4-analytics", "/content"] },
  backlinks: { href: "/backlinks", destination: "Summary snapshots · Backlink lists", prefixes: ["/backlinks"] },
  answers: { href: "/answers/discovery-files", destination: "Audits · Schema drafts · Alt-text drafts · Answer drafts", prefixes: ["/answers"] },
  ai: { href: "/ai/citation-tracking", destination: "Citations · Competitor discovery · Battlecards", prefixes: ["/ai"] },
  studio: { href: "/studio", destination: "Artifact review", prefixes: ["/studio"] },
  reports: { href: "/reports", destination: "Monthly reports · Audit reports", prefixes: ["/reports"] },
};

function isActive(pathname: string, prefixes: string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`) || pathname === prefix);
}

export function Sidebar() {
  const pathname = usePathname();

  return (
    <nav className="sidebar" aria-label="Primary">
      <div className="sidebar-brand">
        3EO<span className="sidebar-brand-dot">&middot;</span>
      </div>
      <div className="sidebar-caption">Search. Answers. Presence.</div>

      <Link href="/" className="sidebar-link" aria-current={pathname === "/" ? "page" : undefined}>
        Overview
      </Link>
      <Link href="/composite-health" className="sidebar-link" aria-current={pathname.startsWith("/composite-health") ? "page" : undefined}>
        Composite health
      </Link>
      <Link href="/opportunities" className="sidebar-link" aria-current={pathname.startsWith("/opportunities") ? "page" : undefined}>
        Work queue
      </Link>

      <div className="sidebar-section-label">Workspaces</div>
      {NAV_GROUPS.map((group) => {
        const link = WORKSPACE_LINKS[group.id];
        if (!link) {
          return (
            <span key={group.id} className="sidebar-future" title="Not yet built in the real app - see apps/web/signal/ for the design reference">
              {group.label}
              <span className="sidebar-future-tag">soon</span>
            </span>
          );
        }
        const active = isActive(pathname, link.prefixes);
        return (
          <Link key={group.id} href={link.href} className="sidebar-link sidebar-workspace-link" aria-current={active ? "page" : undefined}>
            {group.label}
            <span className="sidebar-link-destination">{link.destination}</span>
          </Link>
        );
      })}
    </nav>
  );
}
