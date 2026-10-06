// Nav shape matches the approved Signal design (apps/web/signal/navigation.js
// signalNavigationGroups) - 8 capability groups explicitly naming
// SEO/AEO/GEO, per CLAUDE_HANDOFF.md's "preserve these decisions". Only
// Overview and Work queue are real, working routes; the workspaces are visibly
// present but inert (no fake destination) until their pages are built -
// an empty/missing link would silently misrepresent what exists.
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
        href="/opportunities"
        style={{ display: "block", padding: "8px 10px", borderRadius: 4, color: "#424b5b", fontWeight: 600, marginBottom: 4 }}
      >
        Work queue
      </a>

      <div style={{ marginTop: 16, fontSize: 11, fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", padding: "0 10px" }}>
        Workspaces
      </div>
      {NAV_GROUPS.map((group) => (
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
