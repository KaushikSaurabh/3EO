import type { MetricDefinition } from "@/components/AnalyticsPage";

const RANK_METRIC: MetricDefinition = {
  key: "serp_rank_position", label: "SERP rank position",
  description: "Recorded rank position, kept separate by stored dimension hash.", format: "number", color: "var(--seo)",
};

export const SEARCH_MODULES = {
  keywords: {
    href: "/search/keyword-research", label: "Keyword research", taskId: "keyword-research",
    description: "Recorded keyword opportunities and search-volume observations, grouped by keyword.",
    emptyLabel: "No keyword research findings recorded",
    metrics: [{ key: "keyword_search_volume", label: "Keyword search volume", description: "Recorded search volume for this keyword.", format: "number", color: "var(--seo)" }],
  },
  ranks: {
    href: "/search/rank-tracking", label: "Rank tracking", taskId: "rank-tracking",
    description: "Recorded rank-tracking findings and available SERP metric observations.",
    emptyLabel: "No rank tracking findings recorded", metrics: [RANK_METRIC],
  },
  competitors: {
    href: "/search/competitor-benchmark", label: "Competitor benchmark", taskId: "competitor-serp-benchmark",
    description: "Recorded competitor SERP benchmark findings and available SERP metric observations.",
    emptyLabel: "No competitor benchmark findings recorded",
    metrics: [RANK_METRIC, {
      key: "serp_share_of_voice", label: "SERP share of voice",
      description: "Stored numeric share-of-voice values. The scale has not been confirmed; no percentage conversion is assumed.", format: "number", color: "var(--seo)",
    }],
  },
} satisfies Record<string, { href: string; label: string; taskId: string; description: string; emptyLabel: string; metrics: MetricDefinition[] }>;

export type SearchModuleId = keyof typeof SEARCH_MODULES;
