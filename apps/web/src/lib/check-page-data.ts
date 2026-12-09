import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

// When a check last ran and when it runs next, for the page that shows its results.
export interface CheckSchedule { howOften: string; lastRun: Date | null; nextRun: Date }

/** Several checks can feed one page: the page shows the most recent run and the soonest next one. Null when none is scheduled. */
export async function fetchCheckSchedule(db: Kysely<Database>, tenantId: string, taskIds: readonly string[]): Promise<CheckSchedule | null> {
  if (!taskIds.length) return null;
  return withTenant(db, tenantId, async (trx) => {
    const rows = await trx.selectFrom("tenant_task_schedules").select(["cadence", "last_run_at", "next_run_at"])
      .where("tenant_id", "=", tenantId).where("task_id", "in", [...taskIds]).execute();
    if (!rows.length) return null;
    const soonest = [...rows].sort((a, b) => new Date(a.next_run_at).getTime() - new Date(b.next_run_at).getTime())[0]!;
    const ran = rows.map((r) => r.last_run_at).filter((d): d is Date => d !== null).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    return { howOften: soonest.cadence, lastRun: ran[0] ?? null, nextRun: soonest.next_run_at };
  });
}
