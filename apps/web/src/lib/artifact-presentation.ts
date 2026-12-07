import type { ArtifactDetail, ArtifactListFilters } from "./artifacts-data";

// Shared with the finding's same-run artifact summaries.
export const ARTIFACT_STATUS = {
  pending_review: { label: "Pending review", color: "var(--orange)" },
  lint_failed: { label: "Lint failed", color: "var(--red)" },
  approved: { label: "Approved", color: "var(--green)" },
};

// Lists are read-only; approval happens on an artifact's own page (see artifact-approval.ts).
export const STUDIO_REVIEW_NOTICE = "Read-only review. Open an artifact to approve it. Content editing, regeneration and version comparisons are not available here.";
export const STUDIO_DETAIL_NOTICE = "Content editing, regeneration and version comparisons are not available here.";

type ArtifactPayload =
  | { type: "text"; text: string }
  | { type: "structured"; value: unknown }
  | { type: "invalid"; recorded: string };

export function artifactPayload(artifact: Pick<ArtifactDetail, "content" | "storage_ref">): ArtifactPayload {
  if (artifact.content !== null) return { type: "text", text: artifact.content };
  try {
    return { type: "structured", value: JSON.parse(artifact.storage_ref) as unknown };
  } catch {
    // A malformed payload is never represented as empty or successful content.
    return { type: "invalid", recorded: artifact.storage_ref };
  }
}

export function artifactPeriod(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

export function isArtifactId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export type StudioSearchParams = Record<string, string | string[] | undefined>;
export function studioQuery(query: StudioSearchParams) {
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const kind = first(query.kind)?.trim().slice(0, 200) || undefined;
  const requestedStatus = first(query.status);
  const status: ArtifactListFilters["status"] = requestedStatus === "pending_review" || requestedStatus === "lint_failed" || requestedStatus === "approved" ? requestedStatus : undefined;
  const requestedPage = Number(first(query.page));
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
  return { kind, status, page };
}

export function studioPageHref(filters: ArtifactListFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.status) params.set("status", filters.status);
  if (page > 1) params.set("page", String(page));
  return `/studio${params.size ? `?${params}` : ""}`;
}

// Claims the writer could not source are marked [CHECK], and gaps it could not fill [SOURCE NEEDED: ...]. A reviewer
// resolves every one before approving.
const MARKERS = /\[(?:CHECK|SOURCE NEEDED[^\]]*)\]/gi;

export function countCheckMarkers(text: string): number {
  return (text.match(MARKERS) ?? []).length;
}

/** For display only: makes each marker bold so it stands out in the rendered draft. The stored text is unchanged. */
export function emphasiseCheckMarkers(text: string): string {
  return text.replace(MARKERS, (m) => "**" + m + "**");
}

const NOTES_HEADING = "Structure notes for the reviewer";

/** Splits the stored check output into the automatic writing check and the structure notes the writer appended. */
export function splitStructureNotes(lintOutput: string): { check: string; notes: string[] } {
  const at = lintOutput.indexOf(NOTES_HEADING);
  if (at === -1) return { check: lintOutput, notes: [] };
  const notes = lintOutput
    .slice(at)
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^\s*-\s*/, "").trim())
    .filter(Boolean);
  return { check: lintOutput.slice(0, at).trim(), notes };
}
