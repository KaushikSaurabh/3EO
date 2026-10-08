import Link from "next/link";
import { db } from "@/lib/db";
import { fetchFindingsSeverityBreakdown } from "@/lib/findings-data";
import { SEVERITY_COLOR } from "@/lib/finding-presentation";

// Round 012's "monitor" shape rail. Most findings-only tasks have no
// correlated metric_key (confirmed round 005) - this shows a real
// severity breakdown instead of a fabricated trend. Scoped by the SAME
// status this page's table defaults to, not the live severity filter
// (the rail is the module's standing picture, not a filtered view -
// Signal's own history-sheet behaves the same way, independent of the
// data table's filters).
export async function MonitorRail({ tenantId, taskId, status, relatedLinks }: {
  tenantId: string;
  taskId: string;
  status: "open" | "all";
  relatedLinks?: { href: string; label: string }[];
}) {
  const breakdown = await fetchFindingsSeverityBreakdown(db, tenantId, { taskId, status });
  const total = breakdown.reduce((sum, row) => sum + row.count, 0);

  return (
    <aside className="monitor-rail">
      <h2>Severity breakdown</h2>
      {breakdown.length === 0 ? (
        <p className="monitor-rail-empty">No recorded findings for this module.</p>
      ) : (
        <ul className="monitor-severity-list">
          {breakdown.map((row) => (
            <li key={row.severity}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, textTransform: "capitalize" }}>
                <span aria-hidden="true" className="finding-severity-dot" style={{ background: SEVERITY_COLOR[row.severity] ?? "var(--muted)" }} />
                {row.severity}
              </span>
              <span className="monitor-severity-count">{row.count}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="monitor-rail-note">
        {total} {status === "open" ? "open" : "recorded"} {total === 1 ? "finding" : "findings"} for this module, independent of the table&apos;s current filters.
      </p>
      {relatedLinks?.length ? (
        <nav className="monitor-rail-links" aria-label="Related destinations">
          <ul>
            {relatedLinks.map((link) => (
              <li key={link.href}><Link href={link.href}>{link.label} →</Link></li>
            ))}
          </ul>
        </nav>
      ) : null}
    </aside>
  );
}
