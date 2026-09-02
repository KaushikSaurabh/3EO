import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";
import type { Database } from "./types.js";

export function createDb(connectionString: string): Kysely<Database> {
  const pool = new pg.Pool({ connectionString, max: 5 });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}

/**
 * Runs `fn` with app.current_tenant_id set for the duration of one
 * transaction, so every RLS policy in 0001_init.sql actually scopes to
 * this tenant. This is the pattern every task-module DB write must go
 * through — RLS is enforced by using this, not by hoping every
 * hand-written query remembers a WHERE tenant_id = ... clause.
 *
 * set_config's third argument (is_local = true) scopes the setting to
 * the current transaction only — it never leaks to the next job that
 * picks up a pooled connection.
 */
export async function withTenant<T>(
  db: Kysely<Database>,
  tenantId: string,
  fn: (trx: Kysely<Database>) => Promise<T>
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`select set_config('app.current_tenant_id', ${tenantId}, true)`.execute(trx);
    return fn(trx);
  });
}
