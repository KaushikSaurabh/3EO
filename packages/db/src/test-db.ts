import EmbeddedPostgres from "embedded-postgres";
import { readFileSync, readdirSync, promises as fsPromises } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { createDb } from "./client.js";
import type { Kysely } from "kysely";
import type { Database } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface TestDb {
  db: Kysely<Database>;
  port: number;
  teardown: () => Promise<void>;
}

/**
 * Spins up a real, throwaway PostgreSQL instance — via `embedded-postgres`
 * (real Postgres binaries, no Docker, no sudo) — applies 0001_init.sql, and
 * connects test queries through a non-superuser `app_user` role.
 *
 * That last part matters: RLS policies are bypassed for table owners and
 * superusers unless FORCE ROW LEVEL SECURITY is set. Testing RLS while
 * connected as the migration's own superuser would make the test pass for
 * the wrong reason — the policy would never actually run. Connecting as a
 * real least-privilege role is the honest way to verify it, and it's also
 * how the app should connect in production regardless.
 */
export async function startTestDb(port = 25432): Promise<TestDb> {
  const dataDir = path.join(__dirname, "..", `.tmp-pg-${port}`);
  const pgInstance = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port,
    // ponytail: not persistent:false - its cleanup (fs.rm, no retry) races Windows'
    // file-handle release after the process exits. We remove the dir ourselves below.
    persistent: true,
    // Same fix as dev-db.ts: force UTF8/C so a test asserting real Unicode
    // content doesn't silently depend on the host machine's locale.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });

  await pgInstance.initialise();
  await pgInstance.start();
  await pgInstance.createDatabase("threeeo_test");

  const superConnStr = `postgres://postgres:postgres@localhost:${port}/threeeo_test`;
  const superPool = new pg.Pool({ connectionString: superConnStr });

  try {
    const migrationsDir = path.join(__dirname, "..", "migrations");
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    // _migrations table does not natively exist in the test DB until it runs
    // via kysely migrator, but we run SQL sequentially so we must create it here
    // for 0011 to not fail.
    await superPool.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    for (const file of migrationFiles) {
      const sqlContent = readFileSync(path.join(migrationsDir, file), "utf-8");
      await superPool.query(sqlContent);
    }
    await superPool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
          CREATE ROLE app_user LOGIN PASSWORD 'app_user';
        END IF;
      END
      $$;
    `);
    await superPool.query(`GRANT USAGE ON SCHEMA public TO app_user`);
    await superPool.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user`
    );
    await superPool.query(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user`
    );
  } finally {
    await superPool.end();
  }

  const appConnectionString = `postgres://app_user:app_user@localhost:${port}/threeeo_test`;
  const db = createDb(appConnectionString);

  return {
    db,
    port,
    teardown: async () => {
      await db.destroy();
      await pgInstance.stop();
      // Node's fs.rm has built-in retry for the Windows EBUSY/ENOTEMPTY race
      // that embedded-postgres's own (unprotected) cleanup lacks.
      await fsPromises.rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    },
  };
}
