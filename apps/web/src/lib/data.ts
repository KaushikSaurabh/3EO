import { createDb, withTenant } from "@3eo/db/src/client";

// Using the same demo tenant ID as seeded in packages/db/src/seed.ts
const DEMO_TENANT_ID = "fdfe95be-0dff-4af9-b2b0-f02fecf7cb76";

// Instantiate the database
const connectionString = process.env.DATABASE_URL || "postgres://app_user:app_user@localhost:25438/threeeo_dev";
const db = createDb(connectionString);

export async function getOpenFindings() {
  return withTenant(db, DEMO_TENANT_ID, async (trx) => {
    return trx
      .selectFrom("findings")
      .innerJoin("tasks", "findings.task_id", "tasks.task_id")
      .select([
        "findings.id",
        "findings.finding_type",
        "findings.severity",
        "findings.entity_url",
        "findings.first_seen_at",
        "tasks.pillar",
      ])
      .where("findings.resolved_at", "is", null)
      .orderBy("findings.first_seen_at", "desc")
      .limit(100)
      .execute();
  });
}

export async function getTrendMetrics() {
  return withTenant(db, DEMO_TENANT_ID, async (trx) => {
    return trx
      .selectFrom("metrics")
      .select(["id", "metric_key", "value", "period_date", "dimensions"])
      .where("metric_key", "=", "gsc_clicks")
      .orderBy("period_date", "asc")
      .limit(30)
      .execute();
  });
}

export async function getRecentArtifacts() {
  return withTenant(db, DEMO_TENANT_ID, async (trx) => {
    return trx
      .selectFrom("artifacts")
      .select(["id", "kind", "status", "period_start", "period_end", "generated_at"])
      .orderBy("generated_at", "desc")
      .limit(5)
      .execute();
  });
}
