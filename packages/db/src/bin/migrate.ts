import pg from "pg";
import { applyMigrations, resolveSupabaseSsl } from "../migrate.js";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL environment variable is required");
    process.exit(1);
  }

  console.log(`Connecting to: ${connectionString.replace(/:[^:]+@/, ":***@")}`);
  const pool = new pg.Pool({ connectionString, ssl: resolveSupabaseSsl(connectionString) });

  try {
    const { applied } = await applyMigrations(pool, { log: (msg) => console.log(msg) });
    if (applied.length === 0) {
      console.log("No pending migrations - already up to date.");
    } else {
      console.log(`Applied ${applied.length} migration(s): ${applied.join(", ")}`);
    }
    process.exit(0);
  } catch (err) {
    console.error("Migration failed:", err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
