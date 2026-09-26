import { pathToFileURL } from "node:url";
import pg from "pg";
import { createDb, applyMigrations, resolveSupabaseSsl } from "@3eo/db";
import { runTick } from "./runner.js";
import { buildClients } from "./clients.js";

export * from "./runner.js";
export * from "./registry.js";
export * from "./logical-period.js";
export * from "./next-run.js";
export * from "./advisory-lock.js";
export * from "./notifications.js";
export * from "./loop.js";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL environment variable is required");
    process.exit(1);
  }

  // Apply any pending migrations before touching the schema this tick
  // depends on - the actual fix for 4 real migrations (0003-0006) sitting
  // as files for days without ever reaching production, found 2026-09-11.
  // A script someone has to remember to run is the same failure mode with
  // extra steps; this runs on every tick, so a merged migration is live by
  // the next 6h cron fire, not whenever someone happens to run it by hand.
  const migrationPool = new pg.Pool({ connectionString: databaseUrl, ssl: resolveSupabaseSsl(databaseUrl) });
  try {
    const { applied } = await applyMigrations(migrationPool);
    if (applied.length > 0) {
      console.log(`[MIGRATIONS] applied ${applied.length}: ${applied.join(", ")}`);
    }
  } finally {
    await migrationPool.end();
  }

  const db = createDb(databaseUrl);

  try {
    const clients = buildClients();

    const res = await runTick({
      db,
      config: {
        slackWebhookUrl: process.env.SLACK_WEBHOOK_URL,
        telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
        telegramChatId: process.env.TELEGRAM_CHAT_ID,
        heartbeatUrl: process.env.HEARTBEAT_URL,
      },
      clients,
    });

    console.log(
      `[RUNNER TICK COMPLETE] processed: ${res.processedCount}, succeeded: ${res.succeededCount}, failed: ${res.failedCount}, skipped: ${res.skippedCount}`
    );
  } catch (err) {
    console.error("[RUNNER TICK FATAL ERROR]", err);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}

// import.meta.url === `file://${process.argv[1]}` is a common but BROKEN
// self-invocation check on Windows: process.argv[1] is a backslash path
// ("C:\...\index.ts") while import.meta.url is a properly-encoded URL
// ("file:///C:/.../index.ts") - the two never match, so main() silently
// never ran here. pathToFileURL performs the correct, platform-safe
// conversion instead of string concatenation.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
