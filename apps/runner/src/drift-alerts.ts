import type { Kysely } from "kysely";
import { withTenant, type Database } from "@3eo/db";
import type { Logger } from "@3eo/tasks";
import type { RunnerConfig } from "./runner.js";
import { sendSlackNotification, sendTelegramNotification } from "./notifications.js";

// 20 percentage points swing threshold as per OSS geo-aeo-tracker
export const DRIFT_ALERT_THRESHOLD = 20;

export async function checkDriftAlerts(
  db: Kysely<Database>,
  tenantId: string,
  runId: string,
  config: RunnerConfig,
  logger: Logger
): Promise<void> {
  try {
    // metrics has RLS - every query here must run inside withTenant() or it
    // silently sees zero rows (no session tenant context set), same pattern
    // every other query in runner.ts's runTick already uses.
    const currentMetrics = await withTenant(db, tenantId, (trx) =>
      trx
        .selectFrom("metrics")
        .selectAll()
        .where("tenant_id", "=", tenantId)
        .where("run_id", "=", runId)
        .where("metric_key", "in", ["ai_citation_visibility", "ai_citation_share_of_voice"])
        .execute()
    );

    if (currentMetrics.length === 0) {
      return;
    }

    for (const current of currentMetrics) {
      // Find the immediately preceding metric value for the same key and dimensions
      const prev = await withTenant(db, tenantId, (trx) =>
        trx
          .selectFrom("metrics")
          .selectAll()
          .where("tenant_id", "=", tenantId)
          .where("metric_key", "=", current.metric_key)
          .where("dimensions_hash", "=", current.dimensions_hash)
          .where("period_date", "<", current.period_date)
          .orderBy("period_date", "desc")
          .limit(1)
          .executeTakeFirst()
      );

      if (!prev) {
        continue;
      }

      const currentVal = Number(current.value);
      const prevVal = Number(prev.value);

      if (Number.isNaN(currentVal) || Number.isNaN(prevVal)) {
        continue;
      }

      const diff = currentVal - prevVal;

      if (Math.abs(diff) >= DRIFT_ALERT_THRESHOLD) {
        const direction = diff > 0 ? "increased" : "decreased";
        const metricName = current.metric_key === "ai_citation_visibility" ? "AI Citation Visibility" : "AI Citation Share of Voice";

        let dimensionsContext = "";
        try {
          const dims = typeof current.dimensions === "string" ? JSON.parse(current.dimensions) : current.dimensions;
          if (dims && Object.keys(dims).length > 0) {
             const dimStrings = Object.entries(dims).map(([k, v]) => `${k}: ${v}`);
             dimensionsContext = ` (${dimStrings.join(", ")})`;
          }
        } catch {
          // ignore parsing errors
        }

        const message = `Drift Alert for tenant ${tenantId}: ${metricName}${dimensionsContext} ${direction} by ${Math.abs(diff)} points (from ${prevVal} to ${currentVal}) on ${current.period_date}.`;

        logger.info(message);

        await sendSlackNotification(config.slackWebhookUrl, message, logger);
        await sendTelegramNotification(config.telegramBotToken, config.telegramChatId, message, logger);
      }
    }
  } catch (err: unknown) {
    logger.error("Error checking drift alerts", { error: String(err) });
  }
}
