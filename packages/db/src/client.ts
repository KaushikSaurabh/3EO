import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";
import type { Database } from "./types.js";

// pg's default DATE parser returns a JS Date (midnight local time, which
// itself silently shifts the calendar day for any non-UTC timezone) - but
// every DATE column in this schema (metrics.period_date, artifacts.
// period_start/period_end) is typed ColumnType<string, ...> and treated as
// a plain "YYYY-MM-DD" string everywhere it's read (sorted, compared,
// JSON-stringified into a chart's x-axis). Override the parser to return
// the raw string pg received from the wire, matching what the Kysely types
// already document. Global (not pool-scoped) because every DATE column in
// this schema wants this, and pg's type registry is process-wide anyway.
pg.types.setTypeParser(pg.types.builtins.DATE, (val: string) => val);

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
