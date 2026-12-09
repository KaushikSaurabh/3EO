// How each stored metric must be turned into ONE number for a reporting period. The old report summed
// everything except keys containing "position", "ctr" or "score", which produced nonsense: loading time
// summed to 213,414 ms, backlink totals summed across days, average position dragged down by days with
// no impressions (stored as 0). Each metric now has an explicit rule. A metric key that is not listed
// here is shown as its latest recorded value, never guessed at.

export type Aggregation =
  | "sum"       // flows: clicks, impressions, visits (add the days up)
  | "mean"      // levels measured daily: speed, scores, rates (average the days)
  | "latest"    // snapshots: totals that are re-measured, not accumulated (take the newest reading)
  | "ctr"       // derived: total clicks / total impressions
  | "position"; // impression-weighted average, ignoring days with no impressions

export type Unit = "count" | "percent" | "position" | "ms" | "score" | "unitless";
export type SectionId = "search" | "traffic" | "speed" | "health" | "ai" | "backlinks" | "keywords" | "other";

export interface MetricSpec {
  label: string;
  section: SectionId;
  agg: Aggregation;
  unit: Unit;
  /** true: higher is better. false: lower is better. null: no judgement (direction shown as neutral). */
  higherIsBetter: boolean | null;
  source: "gsc" | "ga4" | "psi" | "dataforseo" | "internal";
  help: string;
  /** Which dimension splits this metric into separate lines. */
  splitBy?: "strategy" | "keyword" | "model";
  /** Multiply the stored value by this before showing it (fractions stored as 0 to 1 become percent). */
  scale?: number;
}

export const SECTION_TITLES: Record<SectionId, string> = {
  search: "Google Search",
  traffic: "Website visits",
  speed: "Page speed",
  health: "Health scores",
  ai: "AI answers",
  backlinks: "Backlinks",
  keywords: "Keywords",
  other: "Other measurements",
};

export const SECTION_ORDER: SectionId[] = ["search", "traffic", "speed", "health", "ai", "backlinks", "keywords", "other"];

export const METRIC_CATALOG: Record<string, MetricSpec> = {
  gsc_clicks: { label: "Clicks from Google Search", section: "search", agg: "sum", unit: "count", higherIsBetter: true, source: "gsc", help: "People who clicked through to the site from Google results." },
  gsc_impressions: { label: "Times shown in Google Search", section: "search", agg: "sum", unit: "count", higherIsBetter: true, source: "gsc", help: "How often a page from the site appeared in Google results." },
  gsc_ctr: { label: "Click-through rate", section: "search", agg: "ctr", unit: "percent", higherIsBetter: true, source: "gsc", help: "Clicks divided by times shown." },
  gsc_position: { label: "Average Google position", section: "search", agg: "position", unit: "position", higherIsBetter: false, source: "gsc", help: "Where the site typically appears in results. 1 is the top, so lower is better." },
  ga4_sessions: { label: "Visits (sessions)", section: "traffic", agg: "sum", unit: "count", higherIsBetter: true, source: "ga4", help: "Visits to the site recorded by Google Analytics." },
  ga4_active_users: { label: "Average daily active users", section: "traffic", agg: "mean", unit: "count", higherIsBetter: true, source: "ga4", help: "People active on the site on an average day." },
  ga4_conversions: { label: "Conversions", section: "traffic", agg: "sum", unit: "count", higherIsBetter: true, source: "ga4", help: "Goal completions recorded by Google Analytics." },
  ga4_engagement_rate: { label: "Engagement rate", section: "traffic", agg: "mean", unit: "percent", higherIsBetter: true, source: "ga4", scale: 100, help: "Share of visits that were engaged (stayed, scrolled or converted)." },
  psi_lcp: { label: "Loading speed (Largest Contentful Paint)", section: "speed", agg: "mean", unit: "ms", higherIsBetter: false, source: "psi", splitBy: "strategy", help: "Time until the main content appears. Under 2.5 seconds is good." },
  psi_inp: { label: "Responsiveness (Interaction to Next Paint)", section: "speed", agg: "mean", unit: "ms", higherIsBetter: false, source: "psi", splitBy: "strategy", help: "How quickly the page reacts to a tap or click. Under 200 ms is good." },
  psi_cls: { label: "Visual stability (Cumulative Layout Shift)", section: "speed", agg: "mean", unit: "unitless", higherIsBetter: false, source: "psi", splitBy: "strategy", help: "How much the page jumps while loading. Under 0.1 is good." },
  psi_performance_score: { label: "PageSpeed score (0 to 100)", section: "speed", agg: "mean", unit: "score", higherIsBetter: true, source: "psi", splitBy: "strategy", help: "Google's overall speed rating. 90 and above is good." },
  health_score_overall: { label: "Overall health score", section: "health", agg: "latest", unit: "score", higherIsBetter: true, source: "internal", help: "3EO's combined score across search, answers and AI visibility." },
  health_score_seo: { label: "SEO health score", section: "health", agg: "latest", unit: "score", higherIsBetter: true, source: "internal", help: "Open SEO issues, metric trends and data freshness." },
  health_score_aeo: { label: "Answer-engine health score", section: "health", agg: "latest", unit: "score", higherIsBetter: true, source: "internal", help: "Open issues that stop AI assistants reading the site." },
  health_score_geo: { label: "AI visibility health score", section: "health", agg: "latest", unit: "score", higherIsBetter: true, source: "internal", help: "How visible the brand is in AI answers." },
  // Stored as a share from 0 to 1 by the AI citation check; each reading is one round of questions, so a period is their average.
  ai_citation_visibility: { label: "Mentioned in AI answers", section: "ai", agg: "mean", unit: "percent", higherIsBetter: true, source: "internal", scale: 100, help: "Share of the tracked questions where an AI assistant's answer named the brand." },
  ai_citation_share_of_voice: { label: "Share of mentions against competitors", section: "ai", agg: "mean", unit: "percent", higherIsBetter: true, source: "internal", scale: 100, help: "Of every mention of the brand or a tracked competitor in AI answers, the share that named the brand." },
  ai_citation_visibility_by_model: { label: "Mentioned in AI answers, by assistant", section: "ai", agg: "mean", unit: "percent", higherIsBetter: true, source: "internal", scale: 100, splitBy: "model", help: "Share of the tracked questions where this assistant's answer named the brand." },
  backlinks_summary: { label: "Total backlinks", section: "backlinks", agg: "latest", unit: "count", higherIsBetter: true, source: "dataforseo", help: "Links from other sites pointing to this one (the newest reading)." },
  keyword_search_volume: { label: "Monthly searches", section: "keywords", agg: "latest", unit: "count", higherIsBetter: null, source: "dataforseo", splitBy: "keyword", help: "Estimated monthly searches for a tracked keyword (the newest reading)." },
};

/** Readable fallback for a metric key that has no catalog entry. */
export function humanizeKey(key: string): string {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
