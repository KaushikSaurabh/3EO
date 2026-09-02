import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db";

export async function computeLockKey(
  db: Kysely<Database>,
  tenantId: string,
  taskId: string,
  cadence: string
): Promise<string> {
  const text = `${tenantId}:${taskId}:${cadence}`;
  const res = await sql<{ key: string }>`select hashtextextended(${text}, 0)::text as key`.execute(db);
  return res.rows[0].key;
}

export async function tryAcquireAdvisoryLock(
  db: Kysely<Database>,
  lockKey: string
): Promise<boolean> {
  const res = await sql<{ ok: boolean }>`select pg_try_advisory_lock(${lockKey}::bigint) as ok`.execute(db);
  return res.rows[0]?.ok ?? false;
}

export async function releaseAdvisoryLock(
  db: Kysely<Database>,
  lockKey: string
): Promise<void> {
  await sql`select pg_advisory_unlock(${lockKey}::bigint)`.execute(db);
}
