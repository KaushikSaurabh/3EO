import { sql, type Kysely } from "kysely";
import { withTenant, type Database } from "@3eo/db";

// Tier C tasks use paid services (DataForSEO, Elmo). Paid work is capped by quantity, not money: before one
// starts, the brand must have Tier C enabled and fewer than its monthly allowance of Tier C task runs
// (calendar month, UTC). Otherwise the task is skipped and an open `tier_c_spend_blocked` finding says why,
// so a skip is never mistaken for a clean run. (Finding type name kept so existing findings still resolve.)

export const BLOCKED_FINDING = "tier_c_spend_blocked";
export type GateDecision =
  | { allowed: true }
  | { allowed: false; reason: "disabled" | "quota_reached"; used: number; limit: number };

export function monthStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function decide(enabled: boolean, limit: number, used: number): GateDecision {
  if (!enabled) return { allowed: false, reason: "disabled", used, limit };
  if (used >= limit) return { allowed: false, reason: "quota_reached", used, limit };
  return { allowed: true };
}

const MESSAGE = {
  disabled: "Paid (Tier C) tasks are switched off for this brand, so this task did not run.",
  quota_reached: "This brand has used its monthly allowance of paid task runs, so this task did not run. It will be tried again on its next scheduled run, and the count resets on the first of the month.",
} as const;

/**
 * Returns true when the task may run. For a blocked task it records a skipped run and the finding, and the
 * caller must advance the schedule. For an allowed task it clears any earlier block finding.
 */
export async function applyTierCGate(
  db: Kysely<Database>,
  tenantId: string,
  taskId: string,
  now: Date
): Promise<{ allowed: boolean; decision: GateDecision }> {
  const task = await db.selectFrom("tasks").select("tier").where("task_id", "=", taskId).executeTakeFirst();
  if (task?.tier !== "C") return { allowed: true, decision: { allowed: true } };

  return withTenant(db, tenantId, async (trx) => {
    const tenant = await trx
      .selectFrom("tenants")
      .select(["tier_c_enabled", "tier_c_monthly_task_runs"])
      .where("id", "=", tenantId)
      .executeTakeFirstOrThrow();
    // one run = one execution of a Tier C task; count distinct runs that started this month
    const used = await trx
      .selectFrom("job_run_steps")
      .innerJoin("tasks", "tasks.task_id", "job_run_steps.task_id")
      .select(sql<string>`count(distinct job_run_steps.run_id)`.as("n"))
      .where("job_run_steps.tenant_id", "=", tenantId)
      .where("tasks.tier", "=", "C")
      .where("job_run_steps.created_at", ">=", monthStartUtc(now))
      .executeTakeFirstOrThrow();

    const decision = decide(tenant.tier_c_enabled, tenant.tier_c_monthly_task_runs, Number(used.n));

    const open = trx
      .selectFrom("findings")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("task_id", "=", taskId)
      .where("finding_type", "=", BLOCKED_FINDING)
      .where("resolved_at", "is", null);

    if (decision.allowed) {
      await trx.updateTable("findings").set({ resolved_at: now }).where("tenant_id", "=", tenantId).where("task_id", "=", taskId).where("finding_type", "=", BLOCKED_FINDING).where("resolved_at", "is", null).execute();
      return { allowed: true, decision };
    }

    const run = await trx
      .insertInto("runs")
      .values({ tenant_id: tenantId, cadence: "n/a", trigger_source: "cron", status: "skipped", finished_at: now })
      .returning("id")
      .executeTakeFirstOrThrow();
    const detail = JSON.stringify({ reason: decision.reason, message: MESSAGE[decision.reason], used: decision.used, limit: decision.limit });
    const existing = await open.executeTakeFirst();
    if (existing) {
      await trx.updateTable("findings").set({ run_id: run.id, last_seen_at: now, detail }).where("id", "=", existing.id).execute();
    } else {
      await trx.insertInto("findings").values({ tenant_id: tenantId, task_id: taskId, run_id: run.id, finding_type: BLOCKED_FINDING, severity: "warning", entity_url: null, detail, first_seen_at: now, last_seen_at: now }).execute();
    }
    return { allowed: false, decision };
  });
}
