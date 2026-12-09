// The three research pages beside Search analytics. `figure` is the reading each page lists per keyword.
export const SEARCH_MODULES = {
  keywords: {
    href: "/search/keyword-research", label: "Keyword research", taskId: "keyword-research",
    description: "How often each target keyword is searched, what a click costs and how hard it is to compete for.",
    metrics: ["keyword_search_volume"], figure: "Searches a month", lowerIsBetter: false, watches: "keywords" as const,
    waiting: "Search volumes appear here after the next check.",
  },
  ranks: {
    href: "/search/rank-tracking", label: "Rank tracking", taskId: "rank-tracking",
    description: "Where the site appears in Google for each target keyword.",
    metrics: ["serp_rank_position"], figure: "Position in Google", lowerIsBetter: true, watches: "keywords" as const,
    waiting: "No position has been measured for the target keywords yet. Positions appear here once the site is found in the results for one of them.",
  },
  competitors: {
    href: "/search/competitor-benchmark", label: "Competitor benchmark", taskId: "competitor-serp-benchmark",
    description: "How the site compares with its competitors in Google for the target keywords.",
    metrics: ["serp_share_of_voice", "serp_rank_position"], figure: "Share of results", lowerIsBetter: false, watches: "competitors" as const,
    waiting: "No comparison has been measured yet. It appears here once the site or a competitor is found in the results for a target keyword.",
  },
} satisfies Record<string, { href: string; label: string; taskId: string; description: string; metrics: string[]; figure: string; lowerIsBetter: boolean; watches: "keywords" | "competitors"; waiting: string }>;

export type SearchModuleId = keyof typeof SEARCH_MODULES;
