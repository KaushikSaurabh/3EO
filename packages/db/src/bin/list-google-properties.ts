import fs from "node:fs";
import { google } from "googleapis";

/**
 * Onboarding-time discovery tool, not a task-module capability - this is why
 * it lives here as a standalone bin script (like dev-db.ts/seed.ts) rather
 * than going through ctx.clients. GSC site identifiers come in two
 * incompatible shapes (a URL-prefix string, or "sc-domain:<domain>" for a
 * domain property) and GA4 property IDs are opaque numbers - neither can be
 * guessed or typed correctly. Run this once per new client, right after
 * granting the service account Viewer access, and copy the exact strings it
 * prints into that tenant's tenant_properties row.
 */
async function main() {
  const saPath = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH;
  if (!saPath) {
    console.error("Set GOOGLE_SERVICE_ACCOUNT_JSON_PATH first.");
    process.exit(1);
  }

  const parsed = JSON.parse(fs.readFileSync(saPath, "utf-8"));
  if (!parsed.client_email || !parsed.private_key) {
    console.error("FAIL: JSON is missing client_email or private_key");
    process.exit(1);
  }
  console.log(`Service account: ${parsed.client_email}\n`);

  // --- GSC ---
  console.log("Search Console properties visible to this identity:");
  try {
    const gscAuth = new google.auth.JWT({
      email: parsed.client_email,
      key: parsed.private_key,
      scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
    });
    const res = await google.searchconsole({ version: "v1", auth: gscAuth }).sites.list({});
    const entries = res.data.siteEntry ?? [];
    if (entries.length === 0) {
      console.log("  (none - grant not propagated yet, or granted on a different property)");
    } else {
      for (const e of entries) {
        console.log(`  property_id: ${e.siteUrl}   (permissionLevel: ${e.permissionLevel})`);
      }
    }
  } catch (err) {
    console.error("  GSC lookup failed:", err instanceof Error ? err.message : err);
  }

  // --- GA4 ---
  console.log("\nGA4 properties visible to this identity:");
  try {
    const ga4Auth = new google.auth.JWT({
      email: parsed.client_email,
      key: parsed.private_key,
      scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    });
    const res = await ga4Auth.request<{
      accountSummaries?: Array<{
        displayName?: string;
        propertySummaries?: Array<{ property?: string; displayName?: string }>;
      }>;
    }>({ url: "https://analyticsadmin.googleapis.com/v1beta/accountSummaries" });

    const accounts = res.data.accountSummaries ?? [];
    const properties = accounts.flatMap((a) => a.propertySummaries ?? []);
    if (properties.length === 0) {
      console.log("  (none - grant not propagated yet, or granted on a different property)");
    } else {
      for (const p of properties) {
        // p.property is already "properties/123456789" - the exact string
        // Ga4Client.fetchAnalytics() expects as propertyId.
        console.log(`  property_id: ${p.property}   (${p.displayName})`);
      }
    }
  } catch (err) {
    console.error("  GA4 lookup failed:", err instanceof Error ? err.message : err);
  }
}

main();
