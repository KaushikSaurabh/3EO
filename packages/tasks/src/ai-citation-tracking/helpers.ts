import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { ScrapeResult } from "@3eo/integrations";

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
