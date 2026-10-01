import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { Logger } from "@3eo/tasks";
import type { TaskRegistry } from "./registry.js";
import type { RunnerConfig } from "./runner.js";
import { sendSlackNotification, sendTelegramNotification } from "./notifications.js";

/**
 * Pure diff, kept separate from the DB call below so the actual logic is
 * unit-testable without a real database.
 */
export function findUnreachableTaskIds(registryKeys: string[], seededTaskIds: string[]): string[] {
  const seeded = new Set(seededTaskIds);
  return registryKeys.filter((key) => !seeded.has(key));
}

/**
 * Catches the "registered but unreachable" bug class: a task module fully
 * coded and registered in registry.ts but with no row in the tasks catalog
 * table, so it can never be scheduled for any tenant - runTick's own
 * dueSchedules query never sees it, so nothing ever fails or logs an error,
 * it just silently never runs. Recurred 5 times in this project's history
 * (ai-citation-setup-suggestion, health-score, internal-linking-audit,
 * gsc-health, image-alt-audit) before this check existed, each one found
 * only by manual audit. `tasks` is a shared catalog table, not per-tenant -
 * no RLS, no withTenant() needed, same as registry.ts's own reads of it.
 * Runs once per tick, not per schedule.
 */
export async function checkRegistryConsistency(
  db: Kysely<Database>,
  registry: TaskRegistry,
  config: RunnerConfig,
  logger: Logger
): Promise<void> {
  try {
    const seeded = await db.selectFrom("tasks").select("task_id").execute();
    const missing = findUnreachableTaskIds(Object.keys(registry), seeded.map((t) => t.task_id));

    if (missing.length === 0) {
      return;
    }

    const message =
      `Registry/seed mismatch: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} registered in ` +
      `registry.ts but ${missing.length === 1 ? "has" : "have"} no row in the tasks catalog table - ` +
      `unreachable by runTick for any tenant. Add a seed migration.`;

    logger.error(message);
    await sendSlackNotification(config.slackWebhookUrl, message, logger);
    await sendTelegramNotification(config.telegramBotToken, config.telegramChatId, message, logger);
  } catch (err: unknown) {
    logger.error("Error checking registry consistency", { error: String(err) });
  }
}
