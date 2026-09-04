import { runSeed } from "../seed.js";

async function main() {
  const connectionString =
    process.env.DATABASE_URL ||
    `postgres://${encodeURIComponent(process.env.DEV_PG_APP_USER ?? "app_user")}:${encodeURIComponent(
      process.env.DEV_PG_APP_PASSWORD ?? "app_user"
    )}@localhost:${Number(process.env.DEV_PG_PORT) || 25438}/${process.env.DEV_PG_DB_NAME ?? "threeeo_dev"}`;

  const demoSiteUrl =
    process.env.DEMO_SITE_URL || "https://books.toscrape.com/";

  console.log(`Using Demo Site URL: ${demoSiteUrl}`);
  console.log(`Connecting to: ${connectionString.replace(/:[^:]+@/, ":***@")}`);

  try {
    await runSeed(connectionString, demoSiteUrl);
    console.log("Successfully seeded database.");
    process.exit(0);
  } catch (err) {
    console.error("Failed to seed database:", err);
    process.exit(1);
  }
}

main();
