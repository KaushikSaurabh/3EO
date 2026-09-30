/**
 * Query fan-out analysis - ported from our own archived elmo fork
 * (`KaushikSaurabh/elmo`, `apps/web/src/lib/fanout-analysis.ts`), not
 * reinvented. "Query fan-out" = the sub-queries an AI engine issues to the
 * web while answering a tracked prompt (here: `FullPromptRun.webQueries`).
 *
 * `computeFanoutAnalysis` below is the real elmo aggregator, ported
 * near-verbatim (pure function, no DB/React deps there either). The only
 * real change is `toFanoutAnalysis`, a new adapter that reshapes 3EO's own
 * `FullPromptRun[]` (already assembled per-run in ai-citation-tracking's
 * rollup step) into the `FanoutBreakdownRow[]`/`FanoutModelTotalRow[]`
 * inputs elmo's aggregator expects - elmo read these pre-aggregated from
 * its own SQL view, 3EO has the raw per-run data in memory already, so the
 * adapter does that aggregation instead of a second DB round-trip.
 *
 * elmo excludes two kinds of `web_queries` entries at read time: a query
 * identical to the prompt (real data, but says nothing about how the
 * prompt was rewritten) and a per-provider "unavailable" sentinel some of
 * elmo's providers wrote when a search happened but the query string
 * wasn't exposed. 3EO's own capture path doesn't have that second
 * provider quirk, but the defensive check is cheap to keep.
 */
import type { FullPromptRun } from "./helpers.js";

// ---------------------------------------------------------------------------
// Input rows (mirrors elmo's read-layer shapes, fed here by toFanoutAnalysis
// instead of a SQL read).
// ---------------------------------------------------------------------------

export interface FanoutBreakdownRow {
  prompt_id: string;
  model: string;
  query: string;
  count: number;
  brand_mentions: number;
}

export interface FanoutModelTotalRow {
  model: string;
  runs: number;
  fanout_runs: number;
  total_queries: number;
}

// ---------------------------------------------------------------------------
// Output shapes.
// ---------------------------------------------------------------------------

export interface FanoutQueryStat {
  query: string;
  count: number;
  /** % of this query's runs whose answer mentioned the brand (0..100). */
  brandMentionRate: number;
}

interface QueryPromptRef {
  promptId: string;
  promptValue: string;
  runs: number;
}

export interface TopQueryStat {
  query: string;
  prompts: number;
  runs: number;
  promptRefs: QueryPromptRef[];
}

export interface TermStat {
  term: string;
  count: number;
}

export interface WordChangeStat {
  word: string;
  count: number;
  share: number;
  isStop: boolean;
}

export interface WordChanges {
  added: WordChangeStat[];
  dropped: WordChangeStat[];
  preserved: WordChangeStat[];
}

export interface ModelFanoutStat {
  model: string;
  runs: number;
  fanoutRuns: number;
  totalQueries: number;
  avgPerExecution: number;
  topQueries: FanoutQueryStat[];
}

export interface PromptFanoutStat {
  promptId: string;
  promptValue: string;
  totalQueries: number;
  uniqueQueries: number;
  runs: number;
  avgPerExecution: number;
  variations: FanoutQueryStat[];
}

export interface FanoutAnalysis {
  totalQueries: number;
  uniqueQueries: number;
  fanoutRuns: number;
  totalRuns: number;
  avgPerExecution: number;
  /** Baseline brand-mention rate across all fan-out query instances. Ratio 0..1. */
  coverageRate: number;
  topQueries: FanoutQueryStat[];
  terms: TermStat[];
  wordChanges: WordChanges;
  byModel: ModelFanoutStat[];
  byPrompt: PromptFanoutStat[];
  topByPrompts: TopQueryStat[];
  topByRuns: TopQueryStat[];
}

// ---------------------------------------------------------------------------
// Tunables (unchanged from elmo).
// ---------------------------------------------------------------------------

const LIMITS = {
  topQueries: 25,
  terms: 60,
  wordChanges: 60,
  perModelTop: 8,
  variations: 10,
  breadth: 20,
};

export type FanoutLimitOverrides = Partial<typeof LIMITS>;

/** elmo's provider "search happened but query text unavailable" sentinel - kept as a defensive guard even though 3EO's own providers don't write it today. */
export const UNAVAILABLE_SENTINEL = "unavailable";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "of", "to", "in", "on", "for", "with",
  "by", "at", "from", "as", "is", "are", "was", "were", "be", "been", "being",
  "do", "does", "did", "has", "have", "had", "will", "would", "can", "could",
  "should", "may", "might", "must", "shall", "what", "which", "who", "whom",
  "whose", "how", "when", "where", "why", "that", "this", "these", "those",
  "it", "its", "you", "your", "yours", "i", "me", "my", "we", "our", "ours",
  "they", "them", "their", "he", "she", "his", "her", "about", "into", "over",
  "than", "then", "there", "here", "if", "so", "not", "no", "up", "out",
  "off", "all", "any", "some", "more", "most", "such", "own", "too", "very",
  "s", "t", "re", "ll", "ve", "d", "m",
]);

const norm = (s: string) => s.trim().toLowerCase();
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);

/** Lowercase word tokens; keeps alphanumerics (so "2026", "vs", "g2" survive), drops 1-char noise. */
function tokenize(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length >= 2);
}

type Tally = { count: number; brand: number };
function bump(map: Map<string, Tally>, key: string, count: number, brand: number) {
  const t = map.get(key);
  if (t) {
    t.count += count;
    t.brand += brand;
  } else {
    map.set(key, { count, brand });
  }
}

function toQueryStats(map: Map<string, Tally>, limit: number): FanoutQueryStat[] {
  return [...map.entries()]
    .map(([query, t]) => ({ query, count: t.count, brandMentionRate: pct(t.brand, t.count) }))
    .sort((a, b) => b.count - a.count || a.query.localeCompare(b.query))
    .slice(0, limit);
}

interface FanoutTallies {
  overall: Map<string, Tally>;
  promptsPerQuery: Map<string, Map<string, number>>;
  perModel: Map<string, Map<string, Tally>>;
  perPrompt: Map<string, { value: string; total: number; queries: Map<string, Tally> }>;
  terms: Map<string, number>;
  added: Map<string, number>;
  dropped: Map<string, number>;
  preserved: Map<string, number>;
  totalQueries: number;
  totalBrand: number;
}

function tallyWordChanges(tallies: FanoutTallies, query: string, promptTokens: Set<string>, count: number): void {
  for (const token of tokenize(query)) {
    if (STOPWORDS.has(token)) continue;
    tallies.terms.set(token, (tallies.terms.get(token) ?? 0) + count);
  }

  const queryTokens = new Set(tokenize(query));
  for (const token of queryTokens) {
    if (!promptTokens.has(token)) tallies.added.set(token, (tallies.added.get(token) ?? 0) + count);
  }
  for (const token of promptTokens) {
    const target = queryTokens.has(token) ? tallies.preserved : tallies.dropped;
    target.set(token, (target.get(token) ?? 0) + count);
  }
}

function tallyBreakdown(breakdown: FanoutBreakdownRow[], promptValueMap: Map<string, string>): FanoutTallies {
  const tallies: FanoutTallies = {
    overall: new Map(),
    promptsPerQuery: new Map(),
    perModel: new Map(),
    perPrompt: new Map(),
    terms: new Map(),
    added: new Map(),
    dropped: new Map(),
    preserved: new Map(),
    totalQueries: 0,
    totalBrand: 0,
  };

  const promptTokensByPrompt = new Map<string, Set<string>>();

  for (const row of breakdown) {
    const query = norm(row.query);
    if (!query || query === UNAVAILABLE_SENTINEL) continue;
    tallies.totalQueries += row.count;
    tallies.totalBrand += row.brand_mentions;

    bump(tallies.overall, query, row.count, row.brand_mentions);

    const queryPrompts = tallies.promptsPerQuery.get(query) ?? new Map<string, number>();
    queryPrompts.set(row.prompt_id, (queryPrompts.get(row.prompt_id) ?? 0) + row.count);
    tallies.promptsPerQuery.set(query, queryPrompts);

    const modelQueries = tallies.perModel.get(row.model) ?? new Map<string, Tally>();
    bump(modelQueries, query, row.count, row.brand_mentions);
    tallies.perModel.set(row.model, modelQueries);

    const promptValue = promptValueMap.get(row.prompt_id) ?? "";
    const promptEntry = tallies.perPrompt.get(row.prompt_id) ?? { value: promptValue, total: 0, queries: new Map() };
    promptEntry.total += row.count;
    bump(promptEntry.queries, query, row.count, row.brand_mentions);
    tallies.perPrompt.set(row.prompt_id, promptEntry);

    let promptTokens = promptTokensByPrompt.get(row.prompt_id);
    if (!promptTokens) {
      promptTokens = new Set(tokenize(promptValue));
      promptTokensByPrompt.set(row.prompt_id, promptTokens);
    }
    tallyWordChanges(tallies, query, promptTokens, row.count);
  }

  return tallies;
}

export function computeFanoutAnalysis(
  breakdown: FanoutBreakdownRow[],
  modelTotals: FanoutModelTotalRow[],
  promptValueMap: Map<string, string>,
  opts: {
    promptRuns?: Map<string, number>;
    limits?: FanoutLimitOverrides;
  } = {},
): FanoutAnalysis {
  const { promptRuns } = opts;
  const L = { ...LIMITS, ...opts.limits };

  const { overall, promptsPerQuery, perModel, perPrompt, terms, added, dropped, preserved, totalQueries, totalBrand } =
    tallyBreakdown(breakdown, promptValueMap);

  const coverageRate = totalQueries > 0 ? totalBrand / totalQueries : 0;
  const allQueryStats = toQueryStats(overall, overall.size);
  const topQueries = allQueryStats.slice(0, L.topQueries);

  const termStats: TermStat[] = [...terms.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, L.terms);

  const toWordChanges = (map: Map<string, number>): WordChangeStat[] =>
    [...map.entries()]
      .map(([word, count]) => ({ word, count, share: pct(count, totalQueries), isStop: STOPWORDS.has(word) }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, L.wordChanges);
  const wordChanges: WordChanges = {
    added: toWordChanges(added),
    dropped: toWordChanges(dropped),
    preserved: toWordChanges(preserved),
  };

  const byModel: ModelFanoutStat[] = modelTotals
    .filter((m) => m.runs > 0)
    .map((m) => ({
      model: m.model,
      runs: m.runs,
      fanoutRuns: m.fanout_runs,
      totalQueries: m.total_queries,
      avgPerExecution: m.fanout_runs > 0 ? Math.round((m.total_queries / m.fanout_runs) * 10) / 10 : 0,
      topQueries: perModel.has(m.model) ? toQueryStats(perModel.get(m.model)!, L.perModelTop) : [],
    }))
    .sort((a, b) => b.totalQueries - a.totalQueries || b.runs - a.runs);

  const byPrompt: PromptFanoutStat[] = [...perPrompt.entries()]
    .map(([promptId, pp]) => {
      const runs = promptRuns?.get(promptId) ?? 0;
      return {
        promptId,
        promptValue: pp.value,
        totalQueries: pp.total,
        uniqueQueries: pp.queries.size,
        runs,
        avgPerExecution: runs > 0 ? Math.round((pp.total / runs) * 10) / 10 : 0,
        variations: toQueryStats(pp.queries, L.variations),
      };
    })
    .sort((a, b) => b.totalQueries - a.totalQueries);

  const breadthStats: TopQueryStat[] = [...overall.entries()].map(([query, t]) => {
    const per = promptsPerQuery.get(query) ?? new Map<string, number>();
    const promptRefs: QueryPromptRef[] = [...per.entries()]
      .map(([promptId, runs]) => ({ promptId, promptValue: promptValueMap.get(promptId) ?? "", runs }))
      .sort((a, b) => b.runs - a.runs || a.promptValue.localeCompare(b.promptValue));
    return { query, prompts: per.size, runs: t.count, promptRefs };
  });
  const topByPrompts = [...breadthStats]
    .sort((a, b) => b.prompts - a.prompts || b.runs - a.runs || a.query.localeCompare(b.query))
    .slice(0, L.breadth);
  const topByRuns = [...breadthStats]
    .sort((a, b) => b.runs - a.runs || b.prompts - a.prompts || a.query.localeCompare(b.query))
    .slice(0, L.breadth);

  const totalRuns = modelTotals.reduce((s, m) => s + m.runs, 0);
  const fanoutRuns = modelTotals.reduce((s, m) => s + m.fanout_runs, 0);

  return {
    totalQueries,
    uniqueQueries: overall.size,
    fanoutRuns,
    totalRuns,
    avgPerExecution: fanoutRuns > 0 ? Math.round((totalQueries / fanoutRuns) * 10) / 10 : 0,
    coverageRate,
    topQueries,
    terms: termStats,
    wordChanges,
    byModel,
    byPrompt,
    topByPrompts,
    topByRuns,
  };
}

// ---------------------------------------------------------------------------
// 3EO adapter: FullPromptRun[] (already assembled in-memory by the rollup
// step) -> the breakdown/modelTotals/promptValueMap shape computeFanoutAnalysis
// expects. elmo read these pre-aggregated from a SQL view; 3EO has the raw
// per-run data already, so aggregation happens here instead of a second
// DB round-trip.
// ---------------------------------------------------------------------------

export function analyzeQueryFanOut(runs: FullPromptRun[]): FanoutAnalysis {
  const breakdown: FanoutBreakdownRow[] = [];
  const promptValueMap = new Map<string, string>();
  const promptRuns = new Map<string, number>();
  const modelStats = new Map<string, { runs: number; fanoutRuns: number; totalQueries: number }>();

  for (const run of runs) {
    promptValueMap.set(run.promptId, run.promptValue);
    promptRuns.set(run.promptId, (promptRuns.get(run.promptId) ?? 0) + 1);

    const model = modelStats.get(run.model) ?? { runs: 0, fanoutRuns: 0, totalQueries: 0 };
    model.runs += 1;

    const normalizedPrompt = norm(run.promptValue);
    let queriesInThisRun = 0;
    for (const rawQuery of run.webQueries ?? []) {
      const query = rawQuery.trim();
      if (!query || query.length < 3) continue;
      if (norm(query) === normalizedPrompt) continue; // identical to prompt - not a real expansion
      if (norm(query) === UNAVAILABLE_SENTINEL) continue;

      breakdown.push({
        prompt_id: run.promptId,
        model: run.model,
        query,
        count: 1,
        brand_mentions: run.brandMentioned ? 1 : 0,
      });
      queriesInThisRun += 1;
    }

    if (queriesInThisRun > 0) model.fanoutRuns += 1;
    model.totalQueries += queriesInThisRun;
    modelStats.set(run.model, model);
  }

  const modelTotals: FanoutModelTotalRow[] = [...modelStats.entries()].map(([model, s]) => ({
    model,
    runs: s.runs,
    fanout_runs: s.fanoutRuns,
    total_queries: s.totalQueries,
  }));

  return computeFanoutAnalysis(breakdown, modelTotals, promptValueMap, { promptRuns });
}
