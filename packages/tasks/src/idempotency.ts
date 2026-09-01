import { createHash } from "node:crypto";

/**
 * Deterministic idempotency key for one execution of one task's step,
 * for one tenant, in one logical period.
 *
 * MUST be derived only from these four identifiers — never from a
 * run's start time or any other "when did we try" value, or a retry
 * mints a new key and the DB UNIQUE constraint stops preventing
 * anything (see BUILD_PLAN.md §2).
 */
export function deriveIdempotencyKey(input: {
  tenantId: string;
  taskId: string;
  logicalPeriod: string; // e.g. "2026-09-02" (a date) or "2026-09" (a month) — caller decides granularity per task cadence
  stepName: string;
}): string {
  const { tenantId, taskId, logicalPeriod, stepName } = input;
  if (!tenantId || !taskId || !logicalPeriod || !stepName) {
    throw new Error(
      "deriveIdempotencyKey: all of tenantId, taskId, logicalPeriod, stepName are required"
    );
  }
  const canonical = [tenantId, taskId, logicalPeriod, stepName].join("::");
  return createHash("sha256").update(canonical).digest("hex");
}
