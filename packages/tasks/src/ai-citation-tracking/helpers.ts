import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { ScrapeResult } from "@3eo/integrations";

export function stripWww(domain: string): string {
  return domain.replace(/^www\./, "").toLowerCase();
}

export function toVisibilityMetrics(
  captures: Array<{ platform: string; prompt: string; result?: ScrapeResult; error?: string }>,
  siteDomain: string,
  competitorDomains: string[],
  competitorNames: string[],
  brandNames: string[],
  ctx: { tenantId: string; taskId: string; runId: string; periodDate: string; locationCode?: number }
) {
  let successfulCaptures = 0;
  let brandMentions = 0;
  let competitorMentions = 0;

  const brandMentionsByPlatform: Record<string, number> = {};
  const totalByPlatform: Record<string, number> = {};

  const normalizedSiteDomain = stripWww(siteDomain);
  const normalizedCompetitors = competitorDomains.map(stripWww);

  for (const capture of captures) {
    if (capture.error || !capture.result) continue;

    successfulCaptures++;

    const platform = capture.platform;
    totalByPlatform[platform] = (totalByPlatform[platform] || 0) + 1;

    const citations = capture.result.citations || [];
    const textContent = capture.result.textContent || "";

    // Check brand mention
    const hasBrandCitation = citations.some((c) => stripWww(c.domain) === normalizedSiteDomain);
    const hasBrandTextMention = brandNames.some((name) => textContent.toLowerCase().includes(name.toLowerCase()));
    const isBrandMentioned = hasBrandCitation || hasBrandTextMention;

    if (isBrandMentioned) {
      brandMentions++;
      brandMentionsByPlatform[platform] = (brandMentionsByPlatform[platform] || 0) + 1;
    }

    // Check competitor mention (both citations and text)
    const hasCompetitorCitation = citations.some((c) => normalizedCompetitors.includes(stripWww(c.domain)));
    const hasCompetitorTextMention = competitorNames.some((name) => textContent.toLowerCase().includes(name.toLowerCase()));

    if (hasCompetitorCitation || hasCompetitorTextMention) {
      competitorMentions++;
    }
  }

  const metricsRows: any[] = [];

  const common = {
    tenant_id: ctx.tenantId,
    task_id: ctx.taskId,
    run_id: ctx.runId,
    period_date: ctx.periodDate,
  };

  const baseDimensions = ctx.locationCode ? { location: ctx.locationCode } : {};
  const baseDimensionsHash = ctx.locationCode ? `loc:${ctx.locationCode}` : "none";

  // 1. ai_citation_visibility
  const visibility = successfulCaptures > 0 ? brandMentions / successfulCaptures : 0;
  metricsRows.push({
    ...common,
    metric_key: "ai_citation_visibility",
    dimensions: { ...baseDimensions },
    dimensions_hash: baseDimensionsHash,
    value: visibility,
  });

  // 2. ai_citation_share_of_voice
  const totalMentions = brandMentions + competitorMentions;
  const shareOfVoice = totalMentions > 0 ? brandMentions / totalMentions : 0;
  metricsRows.push({
    ...common,
    metric_key: "ai_citation_share_of_voice",
    dimensions: { ...baseDimensions },
    dimensions_hash: baseDimensionsHash,
    value: shareOfVoice,
  });

  // 3. ai_citation_visibility_by_model
  for (const [platform, total] of Object.entries(totalByPlatform)) {
    const platformMentions = brandMentionsByPlatform[platform] || 0;
    const platformVisibility = total > 0 ? platformMentions / total : 0;

    metricsRows.push({
      ...common,
      metric_key: "ai_citation_visibility_by_model",
      dimensions: { ...baseDimensions, model: platform },
      dimensions_hash: ctx.locationCode ? `loc:${ctx.locationCode}|${platform}` : platform,
      value: platformVisibility,
    });
  }

  return metricsRows;
}

export async function toFindingsRows(
  captures: Array<{ platform: string; prompt: string; result?: ScrapeResult; error?: string }>,
  ctx: { tenantId: string; taskId: string; runId: string; db: Kysely<Database> }
) {
  const findings: any[] = [];

  for (const capture of captures) {
    if (capture.error) {
      findings.push({
        tenant_id: ctx.tenantId,
        task_id: ctx.taskId,
        run_id: ctx.runId,
        finding_type: "ai_citation_error",
        severity: "warning",
        entity_url: capture.platform,
        detail: {
          platform: capture.platform,
          prompt: capture.prompt,
          error: capture.error,
          timestamp: new Date().toISOString()
        }
      });
      continue;
    }

    if (!capture.result) continue;

    const { textContent, citations, screenshot } = capture.result;

    let screenshotArtifactId: string | undefined;

    if (screenshot) {
      const artifact = await ctx.db
        .insertInto("artifacts")
        .values({
          tenant_id: ctx.tenantId,
          run_id: ctx.runId,
          kind: "ai_citation_screenshot",
          period_start: new Date().toISOString().slice(0, 10),
          period_end: new Date().toISOString().slice(0, 10),
          // In Phase 1, task modules generating rows in the artifacts table should inline the generated output directly into the storage_ref column (duplicating content) because there is no external object storage.
          storage_ref: JSON.stringify({ imageBase64: screenshot.toString('base64') }),
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      screenshotArtifactId = artifact.id;
    }

    // Create a finding for the text content
    findings.push({
      tenant_id: ctx.tenantId,
      task_id: ctx.taskId,
      run_id: ctx.runId,
      finding_type: "ai_citation",
      severity: "info",
      entity_url: capture.platform,
      detail: {
        platform: capture.platform,
        prompt: capture.prompt,
        textContent,
        citations: citations,
        timestamp: new Date().toISOString(),
        screenshot_artifact_id: screenshotArtifactId
      }
    });
  }

  return findings;
}

export interface FullPromptRun {
  promptId: string;
  promptValue: string;
  brandMentioned: boolean;
  competitorsMentioned: string[];
  webQueries: string[];
  textContent: string;
  model: string;
  rawCitations?: any[];
}

export interface ContentGap {
  promptValue: string;
  promptId: string;
  competitorsMentioned: string[];
  competitorCount: number;
  outreachBrief?: string;
}

export interface WebQueryInsight {
  query: string;
  count: number;
  brandMentionRate: number;
}

export interface SelectedPrompt {
  promptId: string;
  category: "strength" | "opportunity";
  sov: number | null;
}

export interface DiscoveredCompetitor {
  domain: string;
  count: number;
}

export function findDiscoveredCompetitors(
  runs: FullPromptRun[],
  siteDomain: string,
  competitorDomains: string[],
  minMentions = 2
): DiscoveredCompetitor[] {
  const normSiteDomain = stripWww(siteDomain);
  const normCompetitors = competitorDomains.map(stripWww);

  const domainCounts = new Map<string, number>();

  for (const run of runs) {
    if (run.rawCitations) {
      for (const cit of run.rawCitations) {
        const normDomain = stripWww(cit.domain);
        if (normDomain !== normSiteDomain && !normCompetitors.includes(normDomain)) {
          domainCounts.set(normDomain, (domainCounts.get(normDomain) || 0) + 1);
        }
      }
    }
  }

  const discovered: DiscoveredCompetitor[] = [];
  for (const [domain, count] of domainCounts) {
    if (count >= minMentions) {
      discovered.push({ domain, count });
    }
  }

  return discovered.sort((a, b) => b.count - a.count);
}

export function findContentGaps(runs: FullPromptRun[], maxResults = 5): ContentGap[] {
  const byPrompt = new Map<string, FullPromptRun[]>();
  for (const run of runs) {
    if (!byPrompt.has(run.promptId)) byPrompt.set(run.promptId, []);
    byPrompt.get(run.promptId)!.push(run);
  }

  const gaps: ContentGap[] = [];

  for (const [promptId, promptRuns] of byPrompt) {
    const hasBrandMention = promptRuns.some((r) => r.brandMentioned);
    if (hasBrandMention) continue;

    const allCompetitors = new Set<string>();
    for (const run of promptRuns) {
      for (const comp of run.competitorsMentioned) {
        allCompetitors.add(comp);
      }
    }

    if (allCompetitors.size === 0) continue;

    gaps.push({
      promptValue: promptRuns[0].promptValue,
      promptId,
      competitorsMentioned: [...allCompetitors],
      competitorCount: allCompetitors.size,
    });
  }

  return gaps.sort((a, b) => b.competitorCount - a.competitorCount).slice(0, maxResults);
}

export function analyzeWebQueries(runs: FullPromptRun[], maxResults = 10): WebQueryInsight[] {
  const queryStats = new Map<string, { count: number; brandMentions: number }>();

  for (const run of runs) {
    if (!run.webQueries) continue;
    for (const query of run.webQueries) {
      const normalized = query.toLowerCase().trim();
      if (!normalized || normalized.length < 3) continue;
      if (!queryStats.has(normalized)) {
        queryStats.set(normalized, { count: 0, brandMentions: 0 });
      }
      const stats = queryStats.get(normalized)!;
      stats.count++;
      if (run.brandMentioned) stats.brandMentions++;
    }
  }

  return [...queryStats.entries()]
    .map(([query, stats]) => ({
      query,
      count: stats.count,
      brandMentionRate: stats.count > 0 ? Math.round((stats.brandMentions / stats.count) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, maxResults);
}

export function selectRepresentativePrompts(
  promptSoVs: Array<{ promptId: string, sov: number | null, totalCompetitorMentions: number }>,
  isBrandedFn: (promptId: string) => boolean,
  maxSelected = 4
): SelectedPrompt[] {
  const nonBranded = promptSoVs.filter((p) => !isBrandedFn(p.promptId));
  const pool = nonBranded.length >= maxSelected ? nonBranded : promptSoVs;

  const strengths = pool.filter((p) => p.sov !== null && p.sov > 0).sort((a, b) => (b.sov || 0) - (a.sov || 0));
  const contested = pool.filter((p) => p.totalCompetitorMentions > 0);
  const opportunities = contested.filter((p) => (p.sov || 0) < 50).sort((a, b) => (a.sov || 0) - (b.sov || 0));

  const selection = { selected: [] as SelectedPrompt[], seen: new Set<string>() };

  const MAX_PER_CATEGORY = 2;

  function take(poolSrc: typeof strengths, category: "strength" | "opportunity", limit = MAX_PER_CATEGORY) {
    let remaining = limit;
    for (const p of poolSrc) {
      if (remaining <= 0) break;
      if (selection.seen.has(p.promptId)) continue;
      selection.seen.add(p.promptId);
      selection.selected.push({ promptId: p.promptId, category, sov: p.sov });
      remaining--;
    }
  }

  take(strengths, "strength");
  take(opportunities, "opportunity");

  // Fill up if one category was short
  let remaining = maxSelected - selection.selected.length;
  for (const p of [...strengths, ...opportunities]) {
    if (remaining <= 0) break;
    if (selection.seen.has(p.promptId)) continue;
    selection.seen.add(p.promptId);
    // Determine category based on SOV for fallback
    const category = (p.sov || 0) >= 50 ? "strength" : "opportunity";
    selection.selected.push({ promptId: p.promptId, category, sov: p.sov });
    remaining--;
  }

  return selection.selected;
}
