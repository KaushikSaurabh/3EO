import EmbeddedPostgres from "embedded-postgres";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import { createDb } from "./client.js";
import type { Kysely } from "kysely";
import type { Database } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DevDbConfig {
  port?: number;
  dataDir?: string;
  dbName?: string;
  appUser?: string;
  appPassword?: string;
  superuserPassword?: string;
}

export interface DevDbHandle {
  db: Kysely<Database>;
  port: number;
  appConnectionString: string;
  pgInstance: EmbeddedPostgres;
  stop: () => Promise<void>;
}

export async function startDevDb(config: DevDbConfig = {}): Promise<DevDbHandle> {
  const port = config.port ?? (Number(process.env.DEV_PG_PORT) || 25438);
  const dataDir =
    config.dataDir ??
    process.env.DEV_PG_DATA_DIR ??
    path.join(__dirname, "..", ".dev-pg");
  const dbName = config.dbName ?? process.env.DEV_PG_DB_NAME ?? "threeeo_dev";
  const appUser = config.appUser ?? process.env.DEV_PG_APP_USER ?? "app_user";
  const appPassword =
    config.appPassword ?? process.env.DEV_PG_APP_PASSWORD ?? "app_user";

  const passFilePath = path.join(dataDir, ".superuser_pass");
  let superuserPassword =
    config.superuserPassword ?? process.env.DEV_PG_SUPERUSER_PASSWORD;

  const isInitialized = existsSync(path.join(dataDir, "PG_VERSION"));

  if (!superuserPassword) {
    if (existsSync(passFilePath)) {
      superuserPassword = readFileSync(passFilePath, "utf-8").trim();
    } else {
      superuserPassword = crypto.randomBytes(16).toString("hex");
    }
  }

  const pgInstance = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: superuserPassword,
    port,
    persistent: true,
  });

  if (!isInitialized) {
    await pgInstance.initialise();
    // Save superuser password if not existing
    if (!existsSync(passFilePath)) {
      writeFileSync(passFilePath, superuserPassword, { mode: 0o600 });
    }
  }

  // Ensure listen_addresses = '127.0.0.1' in postgresql.conf
  const confPath = path.join(dataDir, "postgresql.conf");
  if (existsSync(confPath)) {
    let confContent = readFileSync(confPath, "utf-8");
    if (!confContent.includes("listen_addresses = '127.0.0.1'")) {
      confContent += "\nlisten_addresses = '127.0.0.1'\n";
      writeFileSync(confPath, confContent, "utf-8");
    }
  }

  // ponytail: embedded-postgres's own Windows stop() force-kills the whole
  // process tree (taskkill /f /t) and resolves as soon as the MAIN process's
  // exit event fires - child processes (checkpointer, bgwriter, etc.) can
  // still be releasing their shared-memory handles a moment later. A restart
  // right after stop() can hit "pre-existing shared memory block is still
  // in use" as a result. The library's start() also rejects with no error
  // object at all when the process closes early, so a real failure here
  // would otherwise surface as an unhelpful "Unknown Error: undefined".
  // Short retry-with-backoff papers over the race; a genuine failure still
  // throws a real, readable error once retries are exhausted.
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await pgInstance.start();
      break;
    } catch (err) {
      if (attempt === maxAttempts) {
        throw new Error(
          `startDevDb: postgres failed to start on port ${port} after ${maxAttempts} attempts ` +
          `(likely a still-releasing shared-memory segment from a just-stopped instance on Windows). ` +
          `Original rejection: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }

  // Create database if not exists
  const sysConnStr = `postgres://postgres:${encodeURIComponent(
    superuserPassword
  )}@localhost:${port}/postgres`;
  const sysPool = new pg.Pool({ connectionString: sysConnStr });

  try {
    const res = await sysPool.query(
      `SELECT 1 FROM pg_database WHERE datname = $1`,
      [dbName]
    );
    if (res.rowCount === 0) {
      await sysPool.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await sysPool.end();
  }

  // Connect to target database as superuser to run migrations and setup roles
  const superConnStr = `postgres://postgres:${encodeURIComponent(
    superuserPassword
  )}@localhost:${port}/${dbName}`;
  const superPool = new pg.Pool({ connectionString: superConnStr });

  try {
    await superPool.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const appliedRes = await superPool.query(`SELECT name FROM _migrations`);
    const appliedSet = new Set(appliedRes.rows.map((r: { name: string }) => r.name));

    const migrationsDir = path.join(__dirname, "..", "migrations");
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of migrationFiles) {
      if (!appliedSet.has(file)) {
        const sqlContent = readFileSync(path.join(migrationsDir, file), "utf-8");
        await superPool.query(sqlContent);
        await superPool.query(`INSERT INTO _migrations (name) VALUES ($1)`, [file]);
      }
    }

    const escapedRole = `"${appUser.replace(/"/g, '""')}"`;
    const escapedPassword = `'${appPassword.replace(/'/g, "''")}'`;

    const roleRes = await superPool.query(
      `SELECT 1 FROM pg_roles WHERE rolname = $1`,
      [appUser]
    );
    if (roleRes.rowCount === 0) {
      await superPool.query(
        `CREATE ROLE ${escapedRole} LOGIN PASSWORD ${escapedPassword}`
      );
    } else {
      await superPool.query(
        `ALTER ROLE ${escapedRole} WITH LOGIN PASSWORD ${escapedPassword}`
      );
    }

    await superPool.query(`GRANT USAGE ON SCHEMA public TO ${escapedRole}`);
    await superPool.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${escapedRole}`
    );
    await superPool.query(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${escapedRole}`
    );
  } finally {
    await superPool.end();
  }

  const appConnectionString = `postgres://${encodeURIComponent(
    appUser
  )}:${encodeURIComponent(appPassword)}@localhost:${port}/${dbName}`;
  const db = createDb(appConnectionString);

  return {
    db,
    port,
    appConnectionString,
    pgInstance,
    stop: async () => {
      await db.destroy();
      await pgInstance.stop();
    },
  };
}
