import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { ScrapeResult } from "@3eo/integrations";

function stripWww(domain: string): string {
  return domain.replace(/^www\./, "").toLowerCase();
}

export function toVisibilityMetrics(
  captures: Array<{ platform: string; prompt: string; result?: ScrapeResult; error?: string }>,
  siteDomain: string,
  competitorDomains: string[],
  brandNames: string[],
  ctx: { tenantId: string; taskId: string; runId: string; periodDate: string }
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

    // Check competitor mention (citations only)
    const hasCompetitorCitation = citations.some((c) => normalizedCompetitors.includes(stripWww(c.domain)));

    if (hasCompetitorCitation) {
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

  // 1. ai_citation_visibility
  const visibility = successfulCaptures > 0 ? brandMentions / successfulCaptures : 0;
  metricsRows.push({
    ...common,
    metric_key: "ai_citation_visibility",
    dimensions: {},
    dimensions_hash: "none",
    value: visibility,
  });

  // 2. ai_citation_share_of_voice
  const totalMentions = brandMentions + competitorMentions;
  const shareOfVoice = totalMentions > 0 ? brandMentions / totalMentions : 0;
  metricsRows.push({
    ...common,
    metric_key: "ai_citation_share_of_voice",
    dimensions: {},
    dimensions_hash: "none",
    value: shareOfVoice,
  });

  // 3. ai_citation_visibility_by_model
  for (const [platform, total] of Object.entries(totalByPlatform)) {
    const platformMentions = brandMentionsByPlatform[platform] || 0;
    const platformVisibility = total > 0 ? platformMentions / total : 0;

    metricsRows.push({
      ...common,
      metric_key: "ai_citation_visibility_by_model",
      dimensions: { model: platform },
      dimensions_hash: platform,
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
