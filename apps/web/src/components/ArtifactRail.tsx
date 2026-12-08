import Link from "next/link";
import { db } from "@/lib/db";
import { fetchArtifactsStatusBreakdown } from "@/lib/artifacts-data";
import { ARTIFACT_STATUS } from "@/lib/artifact-presentation";

// Round 015's "drafting/report" shape rail, adapted from signal/module-
// views.js's .assignment-sheet/.report-sheet (280px aside: eyebrow,
// heading, a real stat, supporting facts, related links) - Signal's own
// fixture narrates a single active "assignment", which doesn't fit our
// real list-shaped artifact pages (0, 1, or many recorded drafts, not
// one current task). This shows a real status breakdown instead (same
// pattern as MonitorRail's severity breakdown for findings), not an
// invented assignment narrative.
export async function ArtifactRail({ tenantId, kind, relatedLinks }: {
  tenantId: string;
  kind?: string;
  relatedLinks?: { href: string; label: string }[];
}) {
  const breakdown = await fetchArtifactsStatusBreakdown(db, tenantId, kind ? { kind } : {});
  const total = breakdown.reduce((sum, row) => sum + row.count, 0);

  return (
    <aside className="drafting-rail">
      <span className="drafting-rail-eyebrow">{kind ? "Prepared so far" : "Drafts and reports"}</span>
      <div className="drafting-rail-stat">{total}</div>
      <p className="drafting-rail-note">
        {total === 0 ? "Nothing has been prepared yet." : kind ? "Prepared for this brand so far." : "Everything prepared for this brand so far."}
      </p>
      <h2>Where they stand</h2>
      {breakdown.length === 0 ? (
        <p className="monitor-rail-empty">Nothing to count yet.</p>
      ) : (
        <ul className="monitor-severity-list">
          {breakdown.map((row) => (
            <li key={row.status}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <span aria-hidden="true" className="finding-severity-dot" style={{ background: ARTIFACT_STATUS[row.status].color }} />
                {ARTIFACT_STATUS[row.status].label}
              </span>
              <span className="monitor-severity-count">{row.count}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="drafting-rail-note">Open an item to read it and approve it. Nothing is approved or published without you.</p>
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
