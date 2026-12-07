import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import { withTenant } from "@3eo/db";
import type { StepContext, Logger, UsageRecorder } from "@3eo/tasks";
import { deriveIdempotencyKey } from "@3eo/tasks";
import { formatLogicalPeriod } from "./logical-period.js";
import { calculateNextRunAt } from "./next-run.js";
import { computeLockKey, tryAcquireAdvisoryLock, releaseAdvisoryLock } from "./advisory-lock.js";
import { sendSlackNotification, sendTelegramNotification, pingHeartbeat } from "./notifications.js";
import { createDefaultRegistry, type TaskRegistry } from "./registry.js";
import { checkDriftAlerts } from "./drift-alerts.js";
import { checkRegistryConsistency } from "./registry-guard.js";
import { applyTierCGate } from "./spend-gate.js";

export interface RunnerConfig {
  slackWebhookUrl?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  heartbeatUrl?: string;
}

export interface RunTickOptions {
  db: Kysely<Database>;
  registry?: TaskRegistry;
  logger?: Logger;
  usage?: UsageRecorder;
  config?: RunnerConfig;
  clients?: StepContext["clients"];
  now?: Date;
}

export interface RunTickResult {
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
}

export const defaultLogger: Logger = {
  info: (msg, meta) => console.log(`[INFO] ${msg}`, meta ? JSON.stringify(meta) : ""),
  warn: (msg, meta) => console.warn(`[WARN] ${msg}`, meta ? JSON.stringify(meta) : ""),
  error: (msg, meta) => console.error(`[ERROR] ${msg}`, meta ? JSON.stringify(meta) : ""),
};

export const defaultUsageRecorder: UsageRecorder = {
  record: async (_source, _costUsd) => {},
};

function parseStepResult(raw: unknown): unknown {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export async function runTick(options: RunTickOptions): Promise<RunTickResult> {
  const {
    db,
    registry = createDefaultRegistry(),
    logger = defaultLogger,
    usage = defaultUsageRecorder,
    config = {},
    clients = {},
    now = new Date(),
  } = options;

  // Once per tick, not per schedule - not tenant-scoped.
  await checkRegistryConsistency(db, registry, config, logger);

  // Query tenant_task_schedules where next_run_at <= now
  const dueSchedules = await db
    .selectFrom("tenant_task_schedules")
    .selectAll()
    .where("next_run_at", "<=", now)
    .orderBy("next_run_at", "asc")
    .execute();

  let processedCount = 0;
  let succeededCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (const schedule of dueSchedules) {
    const lockKey = await computeLockKey(db, schedule.tenant_id, schedule.task_id, schedule.cadence);
    const acquired = await tryAcquireAdvisoryLock(db, lockKey);

    if (!acquired) {
      logger.info(
        `Overlapping run in flight for tenant ${schedule.tenant_id}, task ${schedule.task_id}, cadence ${schedule.cadence}; skipping`
      );
      skippedCount++;
      continue;
    }

    try {
      processedCount++;
      const entry = registry[schedule.task_id];

      if (!entry) {
        logger.error(`No task module registered for task_id: ${schedule.task_id}`);
        failedCount++;
        continue;
      }

      // Offboarded brand: once its grace period ends, scheduled tasks stop (nothing is deleted). The schedule is
      // left alone so reactivating the brand resumes it.
      const suspended = await db.selectFrom("tenants").select("suspend_at").where("id", "=", schedule.tenant_id).executeTakeFirst();
      if (suspended?.suspend_at && suspended.suspend_at <= now) {
        logger.info(`Tenant ${schedule.tenant_id} is suspended (since ${suspended.suspend_at.toISOString()}); skipping ${schedule.task_id}`);
        skippedCount++;
        continue;
      }

      // Paid (Tier C) tasks only run while the brand has them enabled and is under this month's budget.
      // A blocked task is recorded (skipped run + finding) and the schedule moves on, so it is not
      // retried every tick.
      const gate = await applyTierCGate(db, schedule.tenant_id, schedule.task_id, now);
      if (!gate.allowed) {
        logger.warn(`Tier C gate blocked ${schedule.task_id} for tenant ${schedule.tenant_id}: ${gate.decision.allowed ? "" : gate.decision.reason}`);
        await withTenant(db, schedule.tenant_id, (trx) =>
          trx
            .updateTable("tenant_task_schedules")
            .set({ next_run_at: calculateNextRunAt(schedule.cadence, schedule.next_run_at) })
            .where("id", "=", schedule.id)
            .execute()
        );
        skippedCount++;
        continue;
      }

      // Create a runs row with status 'running' using withTenant
      const run = await withTenant(db, schedule.tenant_id, async (trx) => {
        return trx
          .insertInto("runs")
          .values({
            tenant_id: schedule.tenant_id,
            cadence: schedule.cadence,
            trigger_source: "cron",
            status: "running",
          })
          .returningAll()
          .executeTakeFirstOrThrow();
      });

      const logicalPeriod = formatLogicalPeriod(schedule.cadence, schedule.next_run_at);

      let currentInput: unknown;
      let taskFailed = false;
      let taskError: Error | null = null;

      try {
        // Prepare initial step input
        currentInput = await withTenant(db, schedule.tenant_id, async (trx) => {
          return entry.prepareInput(trx, schedule.tenant_id, run.id);
        });

        for (const step of entry.module.steps) {
          const idempotencyKey = deriveIdempotencyKey({
            tenantId: schedule.tenant_id,
            taskId: schedule.task_id,
            logicalPeriod,
            stepName: step.name,
          });

        // Check/Insert job_run_steps using withTenant
        const stepRecord = await withTenant(db, schedule.tenant_id, async (trx) => {
          const existing = await trx
            .selectFrom("job_run_steps")
            .selectAll()
            .where("idempotency_key", "=", idempotencyKey)
            .executeTakeFirst();

          if (existing) {
            if (existing.status === "succeeded") {
              return { existing, isCompleted: true };
            }
            // Update existing step row to 'running'
            const updated = await trx
              .updateTable("job_run_steps")
              .set({
                status: "running",
                attempts: existing.attempts + 1,
                last_error: null,
                updated_at: new Date(),
              })
              .where("id", "=", existing.id)
              .returningAll()
              .executeTakeFirstOrThrow();
            return { existing: updated, isCompleted: false };
          }

          // Insert new job_run_steps row
          const inserted = await trx
            .insertInto("job_run_steps")
            .values({
              tenant_id: schedule.tenant_id,
              run_id: run.id,
              task_id: schedule.task_id,
              step_name: step.name,
              idempotency_key: idempotencyKey,
              status: "running",
              attempts: 1,
              last_error: null,
            })
            .returningAll()
            .executeTakeFirstOrThrow();

          return { existing: inserted, isCompleted: false };
        });

        if (stepRecord.isCompleted) {
          logger.info(
            `Step ${step.name} already succeeded for key ${idempotencyKey}; resuming with stored result`
          );
          currentInput = parseStepResult(stepRecord.existing.result);
          continue;
        }

        const stepRowId = stepRecord.existing.id;

        try {
          const stepOutput = await withTenant(db, schedule.tenant_id, async (trx) => {
            const stepCtx: StepContext = {
              tenantId: schedule.tenant_id,
              db: trx,
              logger,
              usage: {
                record: async (source, costUsd) => {
                  if (costUsd > 0) {
                    await trx
                      .insertInto("usage_ledger")
                      .values({
                        tenant_id: schedule.tenant_id,
                        source,
                        cost_usd: costUsd.toString(),
                      })
                      .execute();
                  }
                  if (usage && usage !== defaultUsageRecorder) {
                    await usage.record(source, costUsd);
                  }
                },
              },
              clients,
            };
            return step.run(stepCtx, currentInput);
          });

          await withTenant(db, schedule.tenant_id, async (trx) => {
            await trx
              .updateTable("job_run_steps")
              .set({
                status: "succeeded",
                result: JSON.stringify(stepOutput) ?? null,
                updated_at: new Date(),
              })
              .where("id", "=", stepRowId)
              .execute();
          });

          currentInput = stepOutput;
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          taskFailed = true;
          taskError = err instanceof Error ? err : new Error(errMsg);

          await withTenant(db, schedule.tenant_id, async (trx) => {
            await trx
              .updateTable("job_run_steps")
              .set({
                status: "failed",
                last_error: errMsg,
                updated_at: new Date(),
              })
              .where("id", "=", stepRowId)
              .execute();
          });

          break; // Stop running further steps for this task
        }
      }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        taskFailed = true;
        taskError = err instanceof Error ? err : new Error(errMsg);
      }

      if (taskFailed) {
        failedCount++;
        await withTenant(db, schedule.tenant_id, async (trx) => {
          await trx
            .updateTable("runs")
            .set({
              status: "failed",
              finished_at: new Date(),
            })
            .where("id", "=", run.id)
            .execute();
        });

        const failureMessage = `Task ${schedule.task_id} failed for tenant ${schedule.tenant_id}: ${taskError?.message}`;
        await sendSlackNotification(config.slackWebhookUrl, failureMessage, logger);
        await sendTelegramNotification(config.telegramBotToken, config.telegramChatId, failureMessage, logger);
      } else {
        succeededCount++;
        await withTenant(db, schedule.tenant_id, async (trx) => {
          await trx
            .updateTable("runs")
            .set({
              status: "succeeded",
              finished_at: new Date(),
            })
            .where("id", "=", run.id)
            .execute();

          const nextRunAt = calculateNextRunAt(schedule.cadence, schedule.next_run_at);
          await trx
            .updateTable("tenant_task_schedules")
            .set({
              last_run_at: new Date(),
              next_run_at: nextRunAt,
            })
            .where("id", "=", schedule.id)
            .execute();
        });

        await checkDriftAlerts(db, schedule.tenant_id, run.id, config, logger);
      }
    } finally {
      await releaseAdvisoryLock(db, lockKey);
    }
  }

  await pingHeartbeat(config.heartbeatUrl, logger);

  return {
    processedCount,
    succeededCount,
    failedCount,
    skippedCount,
  };
}
