import type { MetricDefinition } from "@/components/AnalyticsPage";

const RANK_METRIC: MetricDefinition = {
  key: "serp_rank_position", label: "SERP rank position",
  description: "Rank position, shown separately for each tracked keyword.", format: "number", color: "var(--seo)",
};

export const SEARCH_MODULES = {
  keywords: {
    href: "/search/keyword-research", label: "Keyword research", taskId: "keyword-research",
    description: "Keyword opportunities and search volumes, grouped by keyword.",
    emptyLabel: "No keyword research results yet",
    metrics: [{ key: "keyword_search_volume", label: "Keyword search volume", description: "Search volume for this keyword.", format: "number", color: "var(--seo)" }],
  },
  ranks: {
    href: "/search/rank-tracking", label: "Rank tracking", taskId: "rank-tracking",
    description: "Rank tracking results and the positions measured.",
    emptyLabel: "No rank tracking results yet", metrics: [RANK_METRIC],
  },
  competitors: {
    href: "/search/competitor-benchmark", label: "Competitor benchmark", taskId: "competitor-serp-benchmark",
    description: "Competitor benchmark results and the positions measured.",
    emptyLabel: "No competitor benchmark results yet",
    metrics: [RANK_METRIC, {
      key: "serp_share_of_voice", label: "SERP share of voice",
      description: "Stored numeric share-of-voice values. The scale has not been confirmed; no percentage conversion is assumed.", format: "number", color: "var(--seo)",
    }],
  },
} satisfies Record<string, { href: string; label: string; taskId: string; description: string; emptyLabel: string; metrics: MetricDefinition[] }>;

export type SearchModuleId = keyof typeof SEARCH_MODULES;
