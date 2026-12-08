export const SEVERITY_COLOR: Record<string, string> = {
  critical: "var(--red)",
  error: "var(--red)",
  warning: "var(--orange)",
  medium: "var(--orange)",
  info: "var(--accent)",
};

import { ISSUE_CATALOG } from "@3eo/tasks/src/audit-report/issue-catalog.js";

/** The plain-language name of a kind of finding: the issue catalogue's title, else a readable version of the stored key. */
export function issueTitle(type: string) {
  return ISSUE_CATALOG[type]?.title ?? fieldLabel(type);
}

// Plain-language names for types where the automatic wording reads wrongly.
const LABELS: Record<string, string> = {
  tier_c_spend_blocked: "Paid task paused (budget)",
  search_query_opportunity: "Search where you could rank higher",
  keyword_opportunity: "A keyword worth targeting",
  cpc: "Cost per click in ads",
  searchVolume: "Searches a month",
  competition: "Competition in ads",
  userCanonical: "Address the page declares as its main one",
  googleCanonical: "Address Google chose as the main one",
  canonical_mismatch: "Google chose a different main address than the page declares",
  ai_citation_setup_suggestion: "Suggested setup for tracking AI citations",
};

export function fieldLabel(value: string) {
  if (Object.prototype.hasOwnProperty.call(LABELS, value)) return LABELS[value]!;
  const label = value.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function timestamp(value: Date | null) {
  return value
    ? `${new Date(value).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`
    : "—";
}

// Stored entities and detail values may contain non-web identifiers. Only
// HTTP(S) destinations become links; React escapes the displayed strings.
export function webUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
