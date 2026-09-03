import { startDevDb } from "../dev-db.js";

async function main() {
  console.log("Starting local dev database...");
  try {
    const handle = await startDevDb();

    console.log("\n========================================================");
    console.log("Local Dev Database is up and running!");
    console.log(`Connection string: ${handle.appConnectionString}`);
    console.log("========================================================\n");
    console.log("Press Ctrl+C to stop the database process.\n");

    let stopping = false;
    const shutdown = async (signal: string) => {
      if (stopping) return;
      stopping = true;
      console.log(`\nReceived ${signal}. Shutting down Postgres...`);
      try {
        await handle.stop();
        console.log("Postgres process stopped cleanly. (Data preserved in data dir).");
        process.exit(0);
      } catch (err) {
        console.error("Error during shutdown:", err);
        process.exit(1);
      }
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (err) {
    console.error("Failed to start dev database:", err);
    process.exit(1);
  }
}

main();
