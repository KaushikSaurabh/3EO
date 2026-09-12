import EmbeddedPostgres from "embedded-postgres";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import { createDb } from "./client.js";
import { applyMigrations } from "./migrate.js";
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
    // Without this, initdb picks up the HOST machine's Windows locale/
    // codepage - on this machine that's English_India.1252, i.e. a WIN1252
    // (not UTF8) database. Every insert then silently works until real
    // Unicode shows up (an LLM draft's typographic spacing, a crawled
    // page's own non-ASCII text) and Postgres rejects it as unencodable.
    // Found 2026-09-12 running blog-post-draft for real, not from review -
    // only takes effect on a FRESH data dir, doesn't fix an already-
    // initialized WIN1252 one.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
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
    await applyMigrations(superPool);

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
