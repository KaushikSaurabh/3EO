import { createDb } from "@3eo/db";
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

  const db = createDb(databaseUrl);

  try {
    const clients = buildClients();

    const res = await runTick({
      db,
      config: {
        slackWebhookUrl: process.env.SLACK_WEBHOOK_URL,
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

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
