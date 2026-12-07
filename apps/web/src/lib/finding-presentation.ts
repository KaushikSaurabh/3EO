export const SEVERITY_COLOR: Record<string, string> = {
  critical: "var(--red)",
  error: "var(--red)",
  warning: "var(--orange)",
  medium: "var(--orange)",
  info: "var(--accent)",
};

// Plain-language names for types where the automatic wording reads wrongly.
const LABELS: Record<string, string> = {
  tier_c_spend_blocked: "Paid task paused (budget)",
  search_query_opportunity: "Search where you could rank higher",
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
