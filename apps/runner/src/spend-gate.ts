import { sql, type Kysely } from "kysely";
import { withTenant, type Database } from "@3eo/db";

// Tier C tasks spend real money (DataForSEO, Elmo). Before one starts, the brand must have Tier C enabled
// and this calendar month's (UTC) paid spend must be under its budget. Otherwise the task is skipped and an
// open `tier_c_spend_blocked` finding says why, so a skip is never mistaken for a clean run.
//
// ponytail: the check runs at the START of a task. One task's own spend can still overshoot the budget by
// that task's cost (cents at DataForSEO prices). Per-call enforcement would need the budget inside
// ctx.usage.record; add it if a single task's cost ever becomes large.

export const BLOCKED_FINDING = "tier_c_spend_blocked";
/** Ledger sources that count toward the Tier C budget. LLM spend (Tier B) has its own, separate concern. */
export const TIER_C_SOURCES: Array<"dataforseo" | "elmo"> = ["dataforseo", "elmo"];

export type GateDecision =
  | { allowed: true }
  | { allowed: false; reason: "disabled" | "budget_reached"; spentUsd: number; budgetUsd: number };

export function monthStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function decide(enabled: boolean, budgetUsd: number, spentUsd: number): GateDecision {
  if (!enabled) return { allowed: false, reason: "disabled", spentUsd, budgetUsd };
  if (spentUsd >= budgetUsd) return { allowed: false, reason: "budget_reached", spentUsd, budgetUsd };
  return { allowed: true };
}

const MESSAGE = {
  disabled: "Paid (Tier C) tasks are switched off for this brand, so this task did not run.",
  budget_reached: "This brand has reached its monthly paid-task budget, so this task did not run. It will be tried again on its next scheduled run, and the count resets on the first of the month.",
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
      .select(["tier_c_enabled", "tier_c_monthly_budget_usd"])
      .where("id", "=", tenantId)
      .executeTakeFirstOrThrow();
    const spent = await trx
      .selectFrom("usage_ledger")
      .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("total"))
      .where("tenant_id", "=", tenantId)
      .where("source", "in", TIER_C_SOURCES)
      .where("occurred_at", ">=", monthStartUtc(now))
      .executeTakeFirstOrThrow();

    const decision = decide(tenant.tier_c_enabled, Number(tenant.tier_c_monthly_budget_usd), Number(spent.total));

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
    const detail = JSON.stringify({ reason: decision.reason, message: MESSAGE[decision.reason], spentUsd: decision.spentUsd, budgetUsd: decision.budgetUsd });
    const existing = await open.executeTakeFirst();
    if (existing) {
      await trx.updateTable("findings").set({ run_id: run.id, last_seen_at: now, detail }).where("id", "=", existing.id).execute();
    } else {
      await trx.insertInto("findings").values({ tenant_id: tenantId, task_id: taskId, run_id: run.id, finding_type: BLOCKED_FINDING, severity: "warning", entity_url: null, detail, first_seen_at: now, last_seen_at: now }).execute();
    }
    return { allowed: false, decision };
  });
}
