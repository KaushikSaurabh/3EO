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
const WORKSPACE_LINKS: Record<string, { href: string; destination: string }> = {
  technical: { href: "/technical/gsc-health", destination: "Health · Sitemaps · Core Web Vitals" },
  search: { href: "/search-analytics", destination: "Analytics · Keywords · Ranks · Competitors" },
  content: { href: "/ga4-analytics", destination: "GA4 · Content health · Internal links" },
  backlinks: { href: "/backlinks", destination: "Summary snapshots · Backlink lists" },
  answers: { href: "/answers/discovery-files", destination: "Audits · Schema drafts · Alt-text drafts · Answer drafts" },
  ai: { href: "/ai/citation-tracking", destination: "Citations · Competitor discovery · Battlecards" },
  studio: { href: "/studio", destination: "Artifact review" },
  reports: { href: "/reports", destination: "Monthly reports · Audit reports" },
};

export function Sidebar() {
  return (
    <nav
      style={{
        width: 260,
        flexShrink: 0,
        background: "var(--pearl)",
        borderRight: "1px solid #dcdad3",
        padding: "20px 16px",
        minHeight: "100vh",
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 2 }}>
        3EO<span style={{ color: "var(--accent)" }}>&middot;</span>
      </div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 24 }}>Search. Answers. Presence.</div>

      <a
        href="/"
        style={{ display: "block", padding: "8px 10px", borderRadius: 4, color: "#424b5b", fontWeight: 600, marginBottom: 4 }}
      >
        Overview
      </a>
      <a
        href="/composite-health"
        style={{ display: "block", padding: "8px 10px", borderRadius: 4, color: "#424b5b", fontWeight: 600, marginBottom: 4 }}
      >
        Composite health
      </a>
      <a
        href="/opportunities"
        style={{ display: "block", padding: "8px 10px", borderRadius: 4, color: "#424b5b", fontWeight: 600, marginBottom: 4 }}
      >
        Work queue
      </a>

      <div style={{ marginTop: 16, fontSize: 11, fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", padding: "0 10px" }}>
        Workspaces
      </div>
      {NAV_GROUPS.map((group) => WORKSPACE_LINKS[group.id] ? (
        <a
          key={group.id}
          href={WORKSPACE_LINKS[group.id].href}
          style={{ display: "block", padding: "8px 10px", color: "var(--ink)", fontSize: 13 }}
        >
          {group.label}
          <span style={{ display: "block", fontSize: 11, color: "var(--muted)" }}>{WORKSPACE_LINKS[group.id].destination}</span>
        </a>
      ) : (
        <span
          key={group.id}
          title="Not yet built in the real app - see apps/web/signal/ for the design reference"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 10px",
            color: "#9aa0ab",
            fontSize: 13,
            cursor: "not-allowed",
          }}
        >
          {group.label}
          <span style={{ fontSize: 10 }}>soon</span>
        </span>
      ))}
    </nav>
  );
}
