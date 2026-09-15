import { readFileSync, readdirSync } from "node:fs";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Supabase's pooler presents a cert chain Node's default trust store
 * doesn't recognize (confirmed live 2026-09-11: plain `ssl: true` fails
 * with "self-signed certificate in certificate chain") - full verification
 * needs their downloadable CA cert (Database settings > SSL Configuration
 * in the dashboard), pointed at via SUPABASE_CA_CERT_PATH. Falls back to
 * encrypted-but-unverified (sslmode=require, not verify-full - real MITM
 * exposure, not just a lint nag) when that's not set, with a loud warning
 * every call rather than a silent gap.
 * ponytail: set SUPABASE_CA_CERT_PATH to close this properly.
 */
export function resolveSupabaseSsl(connectionString: string): pg.PoolConfig["ssl"] {
  if (!connectionString.includes("supabase.co")) return undefined;
  const caPath = process.env.SUPABASE_CA_CERT_PATH;
  if (caPath) {
    return { rejectUnauthorized: true, ca: fs.readFileSync(caPath, "utf-8") };
  }
  console.warn(
    "[db] SUPABASE_CA_CERT_PATH not set - connecting with TLS encryption but WITHOUT " +
    "server certificate verification (real MITM exposure, not just a lint nag). Download the " +
    "CA cert from Database settings > SSL Configuration in the Supabase dashboard and set " +
    "SUPABASE_CA_CERT_PATH to close this properly."
  );
  return { rejectUnauthorized: false };
}

/**
 * Applies every migration under packages/db/migrations/ not already recorded
 * in _migrations, in filename order, tracked so re-running is a clean no-op.
 *
 * Extracted from dev-db.ts's own inline version (2026-09-11) - that one only
 * ever ran against a fresh local embedded-postgres instance, so its "apply
 * everything not yet tracked" logic silently never got exercised against a
 * real, already-partially-migrated database. Real gap this closes: 4 real
 * migrations (0003-0006) had existed as files for days without ever being
 * applied to the actual production Supabase database - nothing in the
 * runner's own path ever called anything like this. Wiring this into
 * apps/runner/src/index.ts's own startup, not just leaving it as a script
 * someone has to remember to run, is the actual fix - a script alone is the
 * same failure mode with extra steps.
 */
export async function applyMigrations(
  pool: pg.Pool,
  opts: { migrationsDir?: string; log?: (msg: string) => void } = {}
): Promise<{ applied: string[] }> {
  const migrationsDir = opts.migrationsDir ?? path.join(__dirname, "..", "migrations");
  const log = opts.log ?? (() => {});

  // Plain `CREATE TABLE IF NOT EXISTS` checks CREATE privilege on the
  // schema unconditionally, even when the table already exists - confirmed
  // live 2026-09-15: the production role lost CREATE on schema public
  // (Supabase revoked the implicit PUBLIC grant it had only ever inherited,
  // never an explicit one) and every tick died here for ~2 days even though
  // _migrations had existed the whole time. to_regclass is a catalog
  // lookup, not a privilege-gated DDL attempt, so the steady-state path
  // (table already exists) needs no CREATE privilege at all. A genuinely
  // fresh database still needs an elevated role for the one-time bootstrap.
  const { rows: [existing] } = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass('public._migrations') IS NOT NULL AS exists`
  );
  if (!existing?.exists) {
    await pool.query(`
      CREATE TABLE _migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
  }

  const appliedRes = await pool.query(`SELECT name FROM _migrations`);
  const appliedSet = new Set(appliedRes.rows.map((r: { name: string }) => r.name));

  const migrationFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  for (const file of migrationFiles) {
    if (appliedSet.has(file)) continue;
    const sqlContent = readFileSync(path.join(migrationsDir, file), "utf-8");
    log(`applying ${file}`);
    await pool.query(sqlContent);
    await pool.query(`INSERT INTO _migrations (name) VALUES ($1)`, [file]);
    applied.push(file);
  }

  return { applied };
}
