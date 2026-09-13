import { runSeed } from "../seed.js";

async function main() {
  const connectionString =
    process.env.DATABASE_URL ||
    `postgres://${encodeURIComponent(process.env.DEV_PG_APP_USER ?? "app_user")}:${encodeURIComponent(
      process.env.DEV_PG_APP_PASSWORD ?? "app_user"
    )}@localhost:${Number(process.env.DEV_PG_PORT) || 25438}/${process.env.DEV_PG_DB_NAME ?? "threeeo_dev"}`;

  const demoSiteUrl =
    process.env.DEMO_SITE_URL || "https://books.toscrape.com/";
  const demoGa4PropertyId = process.env.DEMO_GA4_PROPERTY_ID || "demo_ga4_property";
  const demoBaseUrl = process.env.DEMO_BASE_URL || demoSiteUrl;
  const demoLocationCode = Number(process.env.DEMO_LOCATION_CODE) || 2840;
  const demoLanguageCode = process.env.DEMO_LANGUAGE_CODE || "en";
  const demoTargetKeywords = process.env.DEMO_TARGET_KEYWORDS || undefined;
  const demoCompetitorDomains = process.env.DEMO_COMPETITOR_DOMAINS || undefined;

  console.log(`Using Demo Site URL: ${demoSiteUrl}`);
  console.log(`Using Demo GA4 Property: ${demoGa4PropertyId}`);
  console.log(`Using Demo Base URL: ${demoBaseUrl}`);
  console.log(`Using Demo Locale: location_code=${demoLocationCode} language_code=${demoLanguageCode}`);
  if (demoTargetKeywords) console.log(`Using Demo Target Keywords: ${demoTargetKeywords}`);
  if (demoCompetitorDomains) console.log(`Using Demo Competitor Domains: ${demoCompetitorDomains}`);
  console.log(`Connecting to: ${connectionString.replace(/:[^:]+@/, ":***@")}`);

  try {
    await runSeed(connectionString, demoSiteUrl, demoGa4PropertyId, demoBaseUrl, demoLocationCode, demoLanguageCode, demoTargetKeywords, demoCompetitorDomains);
    console.log("Successfully seeded database.");
    process.exit(0);
  } catch (err) {
    console.error("Failed to seed database:", err);
    process.exit(1);
  }
}

main();
