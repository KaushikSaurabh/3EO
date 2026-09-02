import EmbeddedPostgres from "embedded-postgres";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { createDb } from "./client.js";
import type { Kysely } from "kysely";
import type { Database } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "..", "migrations");

export interface TestDb {
  db: Kysely<Database>;
  port: number;
  teardown: () => Promise<void>;
}

/**
 * Spins up a real, throwaway PostgreSQL instance — via `embedded-postgres`
 * (real Postgres binaries, no Docker, no sudo) — applies all SQL migrations, and
 * connects test queries through a non-superuser `app_user` role.
 */
export async function startTestDb(port = 25432): Promise<TestDb> {
  const dataDir = path.join(__dirname, "..", `.tmp-pg-${port}`);
  const pgInstance = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
  });

  await pgInstance.initialise();
  await pgInstance.start();
  await pgInstance.createDatabase("threeeo_test");

  const superConnStr = `postgres://postgres:postgres@localhost:${port}/threeeo_test`;
  const superPool = new pg.Pool({ connectionString: superConnStr });

  try {
    const migrationFiles = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of migrationFiles) {
      const sqlContent = readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8");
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
    },
  };
}
